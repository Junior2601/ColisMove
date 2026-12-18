import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, CalendarDays, Eye, EyeOff, Flag, Lock, LockOpen, MessageCircle, Pencil, Plane, SendHorizontal, Trash2,
} from "lucide-react";
import Layout from "../../components/Layout";
import {
  Badge, ErrorState, LoadMore, Loader, Modal, Notice, Toast, btnDanger, btnOutline, btnPrimary, btnSm, inputClass,
} from "../../components/ui";
import { errorMessage } from "../../api/client";
import { communityApi } from "../../api/community";
import { layoutVariantFor, useAuth } from "../../context/AuthContext";
import { useApi, usePaginated } from "../../hooks/useApi";
import { useFlash } from "../../hooks/useFlash";
import {
  COMMUNITY_POST_STATUS, COMMUNITY_REPORT_REASONS, categoryOf, postDateLabel, postPriceLabel, postRouteLabel,
} from "../../lib/community";
import { formatDateTime, timeAgo } from "../../lib/format";
import { decodeId, paths } from "../../lib/hashid";

const REPLIES_PAGE = 50;

function Avatar({ name, size = "w-8 h-8 text-xs" }) {
  return (
    <span className={`${size} rounded-full bg-ink text-white flex items-center justify-center font-bold shrink-0`}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function AuthorLine({ author, date, edited }) {
  return (
    <span className="inline-flex items-center gap-2 min-w-0 text-[13px]">
      <Avatar name={author.name} />
      <span className="min-w-0">
        <b className="text-ink">{author.name}</b>
        {author.role === "ADMIN" && (
          <>
            {" "}
            <Badge tone="info">Équipe MoveColis</Badge>
          </>
        )}
        <span className="block text-xs text-muted">
          {timeAgo(date)}
          {edited && " · modifié"}
        </span>
      </span>
    </span>
  );
}

/* ===== Conseils de prudence selon la rubrique ===== */
function SafetyNotice({ category }) {
  if (category === "TICKET") {
    return (
      <Notice tone="warn">
        <b>Un billet d'avion est nominatif.</b> Avant de payer, vérifiez auprès de la compagnie que le changement de
        nom est possible et à quel prix. Méfiez-vous des prix trop bas et des demandes d'acompte : MoveColis ne vérifie
        pas les annonces.
      </Notice>
    );
  }
  if (category === "TRAVELER_WANTED") {
    return (
      <Notice>
        Voyageurs : vérifiez toujours le contenu d'un colis avant de l'accepter et refusez tout produit interdit.
      </Notice>
    );
  }
  return null;
}

/* ===== Signaler une publication ou une réponse ===== */
function ReportModal({ target, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const result = await communityApi.report(target, reason, details.trim() || null);
      onDone(result.alreadyReported ? "Vous l'aviez déjà signalé : l'équipe va regarder." : "Merci, l'équipe MoveColis va regarder.");
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  }

  return (
    <Modal open title={target.replyId ? "Signaler cette réponse" : "Signaler cette publication"} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset className="flex flex-col gap-2 mb-4">
          <legend className="text-[13px] font-bold mb-2">Pourquoi ?</legend>
          {COMMUNITY_REPORT_REASONS.map((r) => (
            <label
              key={r.key}
              className={`flex items-center gap-2.5 border rounded-lg px-3.5 py-3 cursor-pointer text-sm font-semibold transition ${
                reason === r.key ? "border-ink bg-surface" : "border-line"
              }`}
            >
              <input type="radio" name="reason" value={r.key} checked={reason === r.key}
                onChange={() => setReason(r.key)} className="accent-primary" />
              {r.label}
            </label>
          ))}
        </fieldset>
        <label className="block text-[13px] font-bold mb-1.5" htmlFor="report-details">
          Précisions (facultatif)
        </label>
        <textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} rows={3}
          className={`${inputClass} resize-none`} placeholder="Ce qui vous semble anormal…" />
        {error && <Notice tone="danger">{error}</Notice>}
        <button type="submit" disabled={!reason || sending} className={`${btnPrimary} w-full mt-4`}>
          {sending ? "Envoi…" : "Envoyer le signalement"}
        </button>
      </form>
    </Modal>
  );
}

/* ===== Premier message privé à l'auteur ===== */
function ContactModal({ post, onClose }) {
  const navigate = useNavigate();
  const [message, setMessage] = useState(`Bonjour, votre annonce « ${post.title} » m'intéresse.`);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const { conversationId } = await communityApi.contact(post.id, message.trim());
      navigate(paths.conversation(conversationId));
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  }

  return (
    <Modal open title={`Écrire à ${post.author.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="text-[13px] text-muted mb-3">
          Votre message arrive dans sa messagerie MoveColis. Vos coordonnées ne sont pas partagées.
        </p>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={4} required
          aria-label="Votre message" className={`${inputClass} resize-none`} />
        {error && <Notice tone="danger">{error}</Notice>}
        <button type="submit" disabled={!message.trim() || sending} className={`${btnPrimary} w-full mt-4`}>
          <SendHorizontal size={17} /> {sending ? "Envoi…" : "Envoyer"}
        </button>
      </form>
    </Modal>
  );
}

/* ===== Confirmation avant une action définitive ===== */
function ConfirmModal({ title, text, confirmLabel, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open title={title} onClose={busy ? undefined : onClose}>
      <p className="text-sm text-muted">{text}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex gap-2 mt-5">
        <button type="button" onClick={onClose} disabled={busy} className={`${btnOutline} flex-1`}>
          Retour
        </button>
        <button type="button" onClick={confirm} disabled={busy} className={`${btnDanger} flex-1`}>
          {busy ? "…" : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/* ===== Une réponse du fil ===== */
function ReplyItem({ reply, user, onDelete, onReport, onModerate }) {
  const isAdmin = user?.role === "ADMIN";
  const hidden = reply.status === "HIDDEN";
  const iconBtn = "p-1.5 rounded-full text-muted hover:bg-surface hover:text-ink transition";

  return (
    <div className={`py-3.5 border-b border-line-light last:border-0 ${hidden ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <AuthorLine author={reply.author} date={reply.createdAt} />
        <div className="flex items-center shrink-0">
          {hidden && <Badge tone="danger">Masquée</Badge>}
          {isAdmin && !reply.mine && (
            <button type="button" onClick={() => onModerate(reply, hidden ? "SHOW" : "HIDE")} className={iconBtn}
              aria-label={hidden ? "Réafficher la réponse" : "Masquer la réponse"} title={hidden ? "Réafficher" : "Masquer"}>
              {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
          )}
          {user && !reply.mine && !hidden && (
            <button type="button" onClick={() => onReport(reply)} className={iconBtn} aria-label="Signaler la réponse" title="Signaler">
              <Flag size={15} />
            </button>
          )}
          {(reply.mine || isAdmin) && (
            <button type="button" onClick={() => onDelete(reply)} className={iconBtn} aria-label="Supprimer la réponse" title="Supprimer">
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
      <p className="text-sm mt-1.5 whitespace-pre-wrap wrap-break-word">{reply.body}</p>
    </div>
  );
}

/* ===== Zone de réponse publique ===== */
function ReplyComposer({ onSubmit }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    try {
      await onSubmit(text.trim());
      setText("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3">
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3}
        placeholder="Votre réponse (visible de tous)…" aria-label="Votre réponse"
        className={`${inputClass} resize-none field-sizing-content min-h-24 max-h-60`} />
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex items-center justify-between gap-3 mt-2">
        <span className="text-xs text-muted">Pour parler en privé, utilisez « Écrire à l'auteur ».</span>
        <button type="submit" disabled={!text.trim() || sending} className={`${btnPrimary} ${btnSm} shrink-0`}>
          <SendHorizontal size={15} /> {sending ? "Envoi…" : "Répondre"}
        </button>
      </div>
    </form>
  );
}

export default function CommunityPost() {
  const id = decodeId(useParams().id);
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [flash, showFlash] = useFlash();
  const [modal, setModal] = useState(null); // { type: "contact" | "report" | "delete" | "deleteReply", ... }

  const postQuery = useApi(() => (id ? communityApi.get(id) : Promise.reject(Object.assign(new Error(), { status: 404 }))), [id, user?.id]);
  const replies = usePaginated((page) => (id ? communityApi.replies(id, page) : Promise.resolve({ items: [], total: 0 })), [id, user?.id], REPLIES_PAGE);
  const post = postQuery.data;

  const backLink = (
    <Link to="/communaute" className="inline-flex items-center gap-1.5 font-semibold underline text-sm mt-3 p-2 -ml-2">
      <ArrowLeft size={16} /> Communauté
    </Link>
  );

  if (postQuery.error) {
    const missing = postQuery.error.status === 404;
    return (
      <Layout variant={layoutVariantFor(user)}>
        <div className="max-w-2xl mx-auto pb-8">
          {backLink}
          {missing ? (
            <Notice tone="warn">Cette publication n'existe pas ou n'est plus disponible.</Notice>
          ) : (
            <ErrorState error={postQuery.error} onRetry={postQuery.reload} />
          )}
        </div>
      </Layout>
    );
  }

  if (!post) {
    return (
      <Layout variant={layoutVariantFor(user)}>
        <div className="max-w-2xl mx-auto">
          {backLink}
          <Loader />
        </div>
      </Layout>
    );
  }

  const category = categoryOf(post.category);
  const Icon = category.icon;
  const route = postRouteLabel(post);
  const date = postDateLabel(post);
  const price = postPriceLabel(post);
  const status = COMMUNITY_POST_STATUS[post.status];
  const isAdmin = user?.role === "ADMIN";
  const open = post.status === "PUBLISHED";
  const loginState = { from: { pathname: location.pathname } };

  const updatePost = (updated) => postQuery.setData((current) => ({ ...current, ...updated }));

  async function run(action, success) {
    try {
      await action();
      if (success) showFlash(success);
    } catch (err) {
      showFlash(errorMessage(err), "danger");
    }
  }

  const toggleClosed = () =>
    run(async () => updatePost(await communityApi.setStatus(post.id, open ? "CLOSED" : "PUBLISHED")),
      open ? "Annonce terminée : plus de nouvelles réponses." : "Annonce remise en ligne.");

  const moderatePost = (action) =>
    run(async () => updatePost(await communityApi.moderatePost(post.id, action)),
      action === "HIDE" ? "Publication masquée. L'auteur est prévenu." : "Publication de nouveau visible.");

  const moderateReply = (reply, action) =>
    run(async () => {
      const updated = await communityApi.moderateReply(reply.id, action);
      replies.setItems((items) => items.map((r) => (r.id === reply.id ? { ...r, ...updated } : r)));
    }, action === "HIDE" ? "Réponse masquée." : "Réponse réaffichée.");

  async function addReply(text) {
    const reply = await communityApi.reply(post.id, text);
    updatePost({ replyCount: post.replyCount + 1 });
    if (replies.hasMore) replies.reload(); // pas toutes chargées : on recharge plutôt que d'ajouter en double
    else {
      replies.setItems((items) => [...items, reply]);
      replies.setTotal((total) => total + 1);
    }
  }

  return (
    <Layout variant={layoutVariantFor(user)}>
      <div className="max-w-2xl mx-auto pb-8">
        {backLink}

        {location.state?.justPublished && (
          <Notice tone="success">
            <b>C'est publié !</b> Les membres peuvent vous répondre ici ou vous écrire dans votre messagerie.
          </Notice>
        )}
        {post.status === "HIDDEN" && (
          <Notice tone="danger">
            {isAdmin
              ? "Publication masquée : elle n'est visible que de son auteur et de l'équipe."
              : "Cette publication a été masquée par l'équipe MoveColis car elle ne respecte pas les règles de la communauté. Elle n'est plus visible des autres membres."}
          </Notice>
        )}
        {post.status === "CLOSED" && (
          <Notice>Annonce terminée : on ne peut plus y répondre ni contacter son auteur depuis cette page.</Notice>
        )}

        {/* ===== La publication ===== */}
        <article className="border border-line-light rounded-2xl bg-white px-4 py-4 mt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-primary">
              <Icon size={16} /> {category.single}
            </span>
            {post.status !== "PUBLISHED" && <Badge tone={status.tone}>{status.label}</Badge>}
          </div>
          <h1 className="text-xl font-extrabold tracking-tight leading-snug mt-1.5 wrap-break-word">{post.title}</h1>

          {(route || date || price) && (
            <div className="flex flex-wrap gap-2 mt-3">
              {route && (
                <span className="inline-flex items-center gap-1.5 bg-surface rounded-lg px-3 py-2 text-[13.5px] font-bold">
                  <Plane size={15} className="text-primary" /> {route}
                </span>
              )}
              {date && (
                <span className="inline-flex items-center gap-1.5 bg-surface rounded-lg px-3 py-2 text-[13.5px] font-semibold">
                  <CalendarDays size={15} className="text-muted" /> {date}
                </span>
              )}
              {price && (
                <span className="inline-flex items-center gap-1.5 bg-surface rounded-lg px-3 py-2 text-[13.5px] font-extrabold">
                  {category.key === "TRAVELER_WANTED" ? `Récompense : ${price}` : price}
                </span>
              )}
            </div>
          )}

          <p className="text-[14.5px] leading-relaxed mt-3 whitespace-pre-wrap wrap-break-word">{post.body}</p>

          <div className="flex items-end justify-between gap-2 mt-4">
            <AuthorLine author={post.author} date={post.createdAt} edited={Boolean(post.editedAt)} />
            {user && !post.mine && post.status !== "HIDDEN" && (
              <button type="button" onClick={() => setModal({ type: "report", target: { postId: post.id } })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink underline shrink-0">
                <Flag size={13} /> Signaler
              </button>
            )}
          </div>

          {/* ===== Actions ===== */}
          <div className="flex gap-2 flex-wrap mt-4 pt-4 border-t border-line-light">
            {!post.mine &&
              (post.myConversationId ? (
                <Link to={paths.conversation(post.myConversationId)} className={`${btnPrimary} ${btnSm}`}>
                  <MessageCircle size={15} /> Voir ma conversation
                </Link>
              ) : (
                open &&
                (user ? (
                  <button type="button" onClick={() => setModal({ type: "contact" })} className={`${btnPrimary} ${btnSm}`}>
                    <MessageCircle size={15} /> Écrire à l'auteur
                  </button>
                ) : (
                  <Link to="/connexion" state={loginState} className={`${btnPrimary} ${btnSm}`}>
                    <MessageCircle size={15} /> Écrire à l'auteur
                  </Link>
                ))
              ))}

            {post.mine && (
              <>
                <Link to={paths.communityPostEdit(post.id)} className={`${btnOutline} ${btnSm}`}>
                  <Pencil size={15} /> Modifier
                </Link>
                {post.status !== "HIDDEN" && (
                  <button type="button" onClick={toggleClosed} className={`${btnOutline} ${btnSm}`}>
                    {open ? <Lock size={15} /> : <LockOpen size={15} />} {open ? "Marquer comme terminé" : "Remettre en ligne"}
                  </button>
                )}
              </>
            )}

            {isAdmin && !post.mine && (
              <button type="button" onClick={() => moderatePost(post.status === "HIDDEN" ? "SHOW" : "HIDE")}
                className={`${btnOutline} ${btnSm}`}>
                {post.status === "HIDDEN" ? <Eye size={15} /> : <EyeOff size={15} />}
                {post.status === "HIDDEN" ? "Réafficher" : "Masquer"}
              </button>
            )}

            {(post.mine || isAdmin) && (
              <button type="button" onClick={() => setModal({ type: "delete" })} className={`${btnDanger} ${btnSm}`}>
                <Trash2 size={15} /> Supprimer
              </button>
            )}
          </div>
          {post.moderatedAt && isAdmin && (
            <p className="text-xs text-muted mt-2">Dernière modération le {formatDateTime(post.moderatedAt)}.</p>
          )}
        </article>

        <SafetyNotice category={post.category} />

        {/* ===== Réponses ===== */}
        <section aria-label="Réponses" className="mt-5">
          <h2 className="text-[17px] font-extrabold mb-1">
            {replies.total > 0 ? `${replies.total} réponse${replies.total > 1 ? "s" : ""}` : "Réponses"}
          </h2>

          {replies.error && <ErrorState error={replies.error} onRetry={replies.reload} />}
          {replies.loading && replies.items.length === 0 ? (
            <Loader />
          ) : replies.items.length === 0 ? (
            <p className="text-sm text-muted py-3">{open ? "Pas encore de réponse. Lancez la discussion !" : "Aucune réponse."}</p>
          ) : (
            <div className="border border-line-light rounded-2xl bg-white px-4">
              {replies.items.map((reply) => (
                <ReplyItem key={reply.id} reply={reply} user={user}
                  onDelete={(r) => setModal({ type: "deleteReply", reply: r })}
                  onReport={(r) => setModal({ type: "report", target: { replyId: r.id } })}
                  onModerate={moderateReply} />
              ))}
            </div>
          )}
          <div className="mt-3">
            <LoadMore hasMore={replies.hasMore} loading={replies.loadingMore} onClick={replies.loadMore} />
          </div>

          {open &&
            (user ? (
              <ReplyComposer onSubmit={addReply} />
            ) : (
              <p className="text-sm text-muted mt-3">
                <Link to="/connexion" state={loginState} className="font-bold underline text-ink">Connectez-vous</Link> pour
                répondre.
              </p>
            ))}
        </section>
      </div>

      {modal?.type === "contact" && <ContactModal post={post} onClose={() => setModal(null)} />}
      {modal?.type === "report" && (
        <ReportModal target={modal.target} onClose={() => setModal(null)}
          onDone={(text) => {
            setModal(null);
            showFlash(text);
          }} />
      )}
      {modal?.type === "delete" && (
        <ConfirmModal
          title="Supprimer la publication"
          text="Elle disparaîtra de la communauté avec ses réponses. Les conversations privées déjà ouvertes restent dans la messagerie."
          confirmLabel="Supprimer"
          onClose={() => setModal(null)}
          onConfirm={async () => {
            await communityApi.remove(post.id);
            navigate(post.mine ? "/communaute?rubrique=mes-publications" : "/communaute", { replace: true });
          }}
        />
      )}
      {modal?.type === "deleteReply" && (
        <ConfirmModal
          title="Supprimer la réponse"
          text="Elle disparaîtra définitivement du fil."
          confirmLabel="Supprimer"
          onClose={() => setModal(null)}
          onConfirm={async () => {
            await communityApi.removeReply(modal.reply.id);
            replies.setItems((items) => items.filter((r) => r.id !== modal.reply.id));
            replies.setTotal((total) => total - 1);
            updatePost({ replyCount: Math.max(0, post.replyCount - 1) });
            setModal(null);
            showFlash("Réponse supprimée.");
          }}
        />
      )}
      <Toast flash={flash} />
    </Layout>
  );
}
