import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, EyeOff, Flag } from "lucide-react";
import Layout from "../../components/Layout";
import {
  Badge, ChipRow, ErrorState, FilterChip, LoadMore, Loader, Toast, btnDanger, btnOutline, btnSm,
} from "../../components/ui";
import { errorMessage } from "../../api/client";
import { communityApi } from "../../api/community";
import { usePaginated } from "../../hooks/useApi";
import { useFlash } from "../../hooks/useFlash";
import { useSocketEvent } from "../../hooks/useSocketEvent";
import { COMMUNITY_POST_STATUS, categoryOf, reportReasonLabel } from "../../lib/community";
import { timeAgo } from "../../lib/format";
import { paths } from "../../lib/hashid";
import { PostCard } from "../communaute/Community";

/* ===== Un contenu signalé (publication ou réponse) ===== */
function ReportItem({ item, onModerate, busy }) {
  const category = categoryOf(item.post.category);
  const status = COMMUNITY_POST_STATUS[item.status];

  return (
    <div className="border border-line-light rounded-2xl bg-white px-4 py-3.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-bold text-danger">
          <Flag size={14} /> {item.reportCount} signalement{item.reportCount > 1 ? "s" : ""}
        </span>
        <span className="text-muted">{timeAgo(item.lastReportedAt)}</span>
      </div>

      <div className="text-xs text-muted mt-1.5">
        {item.target === "REPLY" ? "Réponse sous " : `${category.single} · `}
        <Link to={paths.communityPost(item.postId)} className="font-bold text-ink underline">
          {item.post.title}
        </Link>
        {item.status !== "PUBLISHED" && (
          <>
            {" "}
            <Badge tone={status.tone}>{status.label}</Badge>
          </>
        )}
      </div>

      <p className="text-sm mt-2 whitespace-pre-wrap wrap-break-word line-clamp-6 bg-surface rounded-lg px-3 py-2">{item.body}</p>
      <div className="text-xs text-muted mt-1.5">
        Par <b className="text-ink">{item.author.name}</b>
      </div>

      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {item.reasons.map((reason) => (
          <Badge key={reason} tone="danger">{reportReasonLabel(reason)}</Badge>
        ))}
      </div>
      {item.details.length > 0 && (
        <ul className="mt-2 text-[13px] text-muted list-disc pl-5">
          {item.details.map((text, i) => (
            <li key={i} className="wrap-break-word">« {text} »</li>
          ))}
        </ul>
      )}

      <div className="flex gap-2 flex-wrap mt-3 pt-3 border-t border-line-light">
        {item.status !== "HIDDEN" && (
          <button type="button" disabled={busy} onClick={() => onModerate(item, "HIDE")} className={`${btnDanger} ${btnSm}`}>
            <EyeOff size={15} /> Masquer
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => onModerate(item, "DISMISS")} className={`${btnOutline} ${btnSm}`}>
          <Check size={15} /> {item.status === "HIDDEN" ? "Clore les signalements" : "Rien d'anormal"}
        </button>
      </div>
    </div>
  );
}

function ReportsTab({ showFlash }) {
  const list = usePaginated((page) => communityApi.listReports(page), []);
  const [busyKey, setBusyKey] = useState(null);
  // Nouveau signalement pendant que la page est ouverte
  useSocketEvent("notification:new", (event) => event?.type === "COMMUNITY_REPORT" && list.reload());

  async function moderate(item, action) {
    const key = `${item.target}-${item.replyId ?? item.postId}`;
    setBusyKey(key);
    try {
      if (item.target === "REPLY") await communityApi.moderateReply(item.replyId, action);
      else await communityApi.moderatePost(item.postId, action);
      list.setItems((items) => items.filter((i) => i !== item));
      list.setTotal((total) => total - 1);
      showFlash(action === "HIDE" ? "Contenu masqué." : "Signalements clos, contenu laissé visible.");
    } catch (err) {
      showFlash(errorMessage(err), "danger");
    } finally {
      setBusyKey(null);
    }
  }

  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (list.loading && list.items.length === 0) return <Loader />;
  if (list.items.length === 0) return <p className="text-muted text-sm text-center py-10">🎉 Aucun signalement en attente.</p>;

  return (
    <>
      <div className="flex flex-col gap-3 mb-5">
        {list.items.map((item) => (
          <ReportItem key={`${item.target}-${item.replyId ?? item.postId}`} item={item} onModerate={moderate}
            busy={busyKey === `${item.target}-${item.replyId ?? item.postId}`} />
        ))}
      </div>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.loadMore} />
    </>
  );
}

function HiddenTab() {
  const list = usePaginated((page) => communityApi.list({ hidden: "true", ...page }), []);

  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (list.loading && list.items.length === 0) return <Loader />;
  if (list.items.length === 0) return <p className="text-muted text-sm text-center py-10">Aucune publication masquée.</p>;

  return (
    <>
      <p className="text-[13px] text-muted mb-3">Ouvrez une publication pour la réafficher.</p>
      <div className="flex flex-col gap-3 mb-5">
        {list.items.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
      <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.loadMore} />
    </>
  );
}

export default function AdminCommunaute() {
  const [tab, setTab] = useState("reports");
  const [flash, showFlash] = useFlash();

  return (
    <Layout variant="admin">
      <div className="max-w-2xl mx-auto pb-8">
        <h1 className="text-2xl font-extrabold tracking-tight mt-5 mb-1">Communauté</h1>
        <p className="text-muted text-sm mb-4">
          Tout est publié tout de suite : vous intervenez sur ce que les membres signalent. L'auteur d'une publication
          masquée est prévenu.{" "}
          <Link to="/communaute" className="font-bold underline text-ink">Voir la communauté</Link>
        </p>
        <ChipRow>
          <FilterChip active={tab === "reports"} onClick={() => setTab("reports")}>
            Signalements
          </FilterChip>
          <FilterChip active={tab === "hidden"} onClick={() => setTab("hidden")}>
            Publications masquées
          </FilterChip>
        </ChipRow>
        {tab === "reports" ? <ReportsTab showFlash={showFlash} /> : <HiddenTab />}
      </div>
      <Toast flash={flash} />
    </Layout>
  );
}
