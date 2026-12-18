import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, MessageCircle, Plane, Plus, Search, Users } from "lucide-react";
import Layout from "../../components/Layout";
import { Badge, ChipRow, ErrorState, FilterChip, LoadMore, Loader, btnPrimary, inputClass } from "../../components/ui";
import { communityApi } from "../../api/community";
import { layoutVariantFor, useAuth } from "../../context/AuthContext";
import { usePaginated } from "../../hooks/useApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import {
  COMMUNITY_CATEGORIES, COMMUNITY_POST_STATUS, categoryOf, postDateLabel, postPriceLabel, postRouteLabel,
} from "../../lib/community";
import { timeAgo } from "../../lib/format";
import { paths } from "../../lib/hashid";

const MINE = "mes-publications";
const HIDDEN = "masquees";

/* ===== Carte d'une publication dans le fil ===== */
export function PostCard({ post }) {
  const category = categoryOf(post.category);
  const Icon = category.icon;
  const route = postRouteLabel(post);
  const date = postDateLabel(post);
  const price = postPriceLabel(post);
  const status = post.status !== "PUBLISHED" && COMMUNITY_POST_STATUS[post.status];

  return (
    <Link
      to={paths.communityPost(post.id)}
      className={`block border border-line-light rounded-2xl bg-white px-4 py-3.5 transition hover:shadow-card ${
        post.status === "CLOSED" ? "opacity-75" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-bold text-primary">
          <Icon size={15} /> {category.single}
        </span>
        <span className="text-muted">{timeAgo(post.createdAt)}</span>
      </div>

      <h2 className="font-extrabold text-[15.5px] leading-snug mt-1 line-clamp-2 wrap-break-word">{post.title}</h2>

      {(route || date || price) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] mt-1">
          {route && (
            <span className="inline-flex items-center gap-1 font-semibold">
              <Plane size={13} className="text-muted" /> {route}
            </span>
          )}
          {date && (
            <span className="inline-flex items-center gap-1 text-muted">
              <CalendarDays size={13} /> {date}
            </span>
          )}
          {price && <span className="font-extrabold">{price}</span>}
        </div>
      )}

      <p className="text-[13.5px] text-muted mt-1 line-clamp-2 wrap-break-word">{post.body}</p>

      <div className="flex items-center justify-between gap-2 mt-2.5 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span className="w-6 h-6 rounded-full bg-ink text-white flex items-center justify-center text-[11px] font-bold shrink-0">
            {post.author.name.charAt(0).toUpperCase()}
          </span>
          <b className="text-ink truncate">{post.author.name}</b>
          {post.author.role === "ADMIN" && <Badge tone="info">Équipe</Badge>}
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
          <span className="inline-flex items-center gap-1" aria-label={`${post.replyCount} réponse(s)`}>
            <MessageCircle size={14} /> {post.replyCount}
          </span>
        </span>
      </div>
    </Link>
  );
}

function EmptyFeed({ tab, q, publishTo, publishState }) {
  return (
    <div className="text-center py-12 text-muted text-sm">
      <Users size={36} className="mx-auto mb-2 opacity-40" />
      {q ? (
        <>Aucune publication ne correspond à « {q} ».</>
      ) : tab === MINE ? (
        <>Vous n'avez encore rien publié.</>
      ) : tab === HIDDEN ? (
        <>Aucune publication masquée.</>
      ) : (
        <>Rien ici pour l'instant. Soyez le premier à publier !</>
      )}
      {tab !== HIDDEN && (
        <div className="mt-3">
          <Link to={publishTo} state={publishState} className="font-bold underline text-ink">
            Publier une annonce
          </Link>
        </div>
      )}
    </div>
  );
}

export default function Community() {
  const { user, loading: authLoading } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get("rubrique") ?? "";
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 350);

  const category = COMMUNITY_CATEGORIES.find((c) => c.slug === tab);
  const mine = tab === MINE;
  const hidden = tab === HIDDEN;
  const isAdmin = user?.role === "ADMIN";
  // « Mes publications » sans compte, « Masquées » hors équipe : rien à charger
  const blocked = (mine && !user) || (hidden && !isAdmin);

  const list = usePaginated(
    (page) =>
      blocked
        ? Promise.resolve({ items: [], total: 0 })
        : communityApi.list({
            category: category?.key,
            q: q || undefined,
            mine: mine ? "true" : undefined,
            hidden: hidden ? "true" : undefined,
            ...page,
          }),
    [category?.key, q, mine, hidden, blocked, user?.id]
  );

  function selectTab(slug) {
    const next = new URLSearchParams(params);
    if (slug) next.set("rubrique", slug);
    else next.delete("rubrique");
    setParams(next, { replace: true });
  }

  // Sans compte : connexion, puis retour sur le formulaire (rubrique du fil pré-choisie)
  const publishPath = `/communaute/publier${category ? `?rubrique=${category.slug}` : ""}`;
  const publishTo = user ? publishPath : "/connexion";
  const publishState = user ? undefined : { from: { pathname: "/communaute/publier", search: category ? `?rubrique=${category.slug}` : "" } };

  return (
    <Layout variant={layoutVariantFor(user)}>
      <div className="max-w-2xl mx-auto pb-8">
        <div className="flex items-start justify-between gap-3 mt-5 mb-1">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">Communauté</h1>
            <p className="text-muted text-sm mt-1">
              Billets à céder, colis à envoyer, bons plans : l'entraide entre voyageurs.
            </p>
          </div>
          <Link to={publishTo} state={publishState} className={`${btnPrimary} px-4! py-2.5! text-sm! shrink-0`}>
            <Plus size={17} /> Publier
          </Link>
        </div>

        <div className="relative mt-4 mb-3">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            maxLength={80}
            placeholder="Rechercher : Abidjan, billet, colis…"
            aria-label="Rechercher dans la communauté"
            className={`${inputClass} pl-10! py-2.5!`}
          />
        </div>

        <ChipRow>
          <FilterChip active={!tab} onClick={() => selectTab("")}>
            Tout
          </FilterChip>
          {COMMUNITY_CATEGORIES.map((c) => (
            <FilterChip key={c.key} active={tab === c.slug} onClick={() => selectTab(c.slug)}>
              <c.icon size={15} /> {c.label}
            </FilterChip>
          ))}
          {user && (
            <FilterChip active={mine} onClick={() => selectTab(MINE)}>
              Mes publications
            </FilterChip>
          )}
          {isAdmin && (
            <FilterChip active={hidden} onClick={() => selectTab(HIDDEN)}>
              Masquées
            </FilterChip>
          )}
        </ChipRow>

        {category && <p className="text-[13px] text-muted -mt-1 mb-3">{category.description}</p>}

        {mine && !user && !authLoading ? (
          <div className="text-center py-12 text-muted text-sm">
            <Link to="/connexion" state={{ from: { pathname: "/communaute", search: `?rubrique=${MINE}` } }}
              className="font-bold underline text-ink">
              Connectez-vous
            </Link>{" "}
            pour retrouver vos publications.
          </div>
        ) : (
          <>
            {list.error && <ErrorState error={list.error} onRetry={list.reload} />}
            {(list.loading || authLoading) && list.items.length === 0 ? (
              <Loader />
            ) : list.items.length === 0 ? (
              !list.error && <EmptyFeed tab={tab} q={q} publishTo={publishTo} publishState={publishState} />
            ) : (
              <>
                <div className="flex flex-col gap-3 mb-5">
                  {list.items.map((post) => (
                    <PostCard key={post.id} post={post} />
                  ))}
                </div>
                <LoadMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.loadMore} />
              </>
            )}
          </>
        )}

        <p className="text-xs text-muted text-center mt-2">
          MoveColis ne vérifie pas les annonces : ne payez jamais avant d'avoir vérifié.{" "}
          <Link to="/cgu#communaute" className="font-bold underline">Règles de la communauté</Link>
        </p>
      </div>
    </Layout>
  );
}
