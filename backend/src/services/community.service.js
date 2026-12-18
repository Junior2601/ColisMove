import { withTransaction } from "../config/db.js";
import * as communityModel from "../models/community.model.js";
import * as conversationModel from "../models/conversation.model.js";
import * as userModel from "../models/user.model.js";
import * as conversationService from "./conversation.service.js";
import * as notificationService from "./notification.service.js";
import { COMMUNITY_REPORT_REASON_LABELS } from "../config/constants.js";
import { todayIso } from "../utils/date.js";
import { paths } from "../utils/hashid.js";
import { ownerDisplayName } from "../utils/names.js";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../utils/AppError.js";

/*
 * Espace Communauté : tout le monde lit ; un compte publie, répond, contacte un auteur (messagerie) et signale.
 * Tout est publié tout de suite ; l'équipe modère après coup (masquer, réafficher, écarter un signalement).
 */

const isAdmin = (user) => user?.role === "ADMIN";
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// Ce que voit le lecteur : « mine » à la place de l'identifiant de l'auteur
function present(item, viewer) {
  const { authorId, ...rest } = item;
  return { ...rest, mine: Boolean(viewer && viewer.id === authorId) };
}

/**
 * Publication que ce lecteur a le droit de voir :
 *  - publiée ou terminée : tout le monde
 *  - masquée par l'équipe : son auteur (pour comprendre) et l'équipe
 *  - supprimée : personne
 */
async function visiblePost(id, viewer) {
  const post = await communityModel.findById(id);
  const allowed =
    post &&
    (communityModel.VISIBLE_STATUSES.includes(post.status) ||
      (post.status === "HIDDEN" && (isAdmin(viewer) || viewer?.id === post.authorId)));
  if (!allowed) throw notFound("Cette publication n'existe pas ou n'est plus disponible.");
  return post;
}

// Billet à céder : on ne vend pas un vol déjà parti
function checkTravelDate(input) {
  if (input.category === "TICKET" && input.travelDate < todayIso()) {
    throw badRequest("Données invalides.", [{ field: "travelDate", message: "La date du vol est déjà passée." }]);
  }
}

/* ===================== Lecture ===================== */

export async function listPosts({ category, q, mine, hidden, limit, offset }, viewer) {
  let filters = { statuses: communityModel.VISIBLE_STATUSES };
  if (mine) {
    if (!viewer) throw unauthorized();
    filters = { statuses: ["PUBLISHED", "CLOSED", "HIDDEN"], authorId: viewer.id };
  } else if (hidden) {
    if (!isAdmin(viewer)) throw forbidden("Réservé à l'équipe MoveColis.");
    filters = { statuses: ["HIDDEN"] };
  }
  const result = await communityModel.list({ ...filters, category: category ?? null, q: q ?? null, limit, offset });
  return { items: result.items.map((post) => present(post, viewer)), total: result.total, limit, offset };
}

/** Une publication, avec la conversation déjà ouverte par le lecteur avec son auteur (bouton « Écrire à … ») */
export async function getPost(id, viewer) {
  const post = await visiblePost(id, viewer);
  let myConversationId = null;
  if (viewer && viewer.id !== post.authorId) {
    myConversationId = await conversationModel.findIdForCommunityMember(post.id, viewer.id);
  }
  // Ouvrir la publication, c'est lire les notifications de ses réponses
  notificationService
    .markGroupRead(viewer?.id, notificationService.communityPostGroup(post.id))
    .catch((err) => console.error("[notifications]", err));
  return { ...present(post, viewer), myConversationId };
}

export async function listReplies(postId, { limit, offset }, viewer) {
  await visiblePost(postId, viewer);
  // L'équipe voit aussi les réponses masquées (pour pouvoir les réafficher)
  const statuses = isAdmin(viewer) ? ["PUBLISHED", "HIDDEN"] : ["PUBLISHED"];
  const result = await communityModel.listReplies(postId, { statuses, limit, offset });
  return { items: result.items.map((reply) => present(reply, viewer)), total: result.total, limit, offset };
}

/* ===================== Publier, modifier, terminer, supprimer ===================== */

export async function createPost(input, user) {
  checkTravelDate(input);
  const id = await communityModel.create({ ...input, authorId: user.id });
  return { ...present(await communityModel.findById(id), user), myConversationId: null };
}

// Seul l'auteur modifie sa publication (une publication masquée reste masquée)
async function ownPost(id, user) {
  const post = await communityModel.findById(id);
  if (!post || post.status === "DELETED") throw notFound("Cette publication n'existe pas ou n'est plus disponible.");
  if (post.authorId !== user.id) throw forbidden("Seul l'auteur peut modifier cette publication.");
  return post;
}

export async function updatePost(id, input, user) {
  await ownPost(id, user);
  checkTravelDate(input);
  await communityModel.update(id, input);
  return { ...present(await communityModel.findById(id), user), myConversationId: null };
}

/** Auteur : terminer (billet cédé, voyageur trouvé, question résolue) ou rouvrir */
export async function setPostStatus(id, status, user) {
  const post = await ownPost(id, user);
  if (post.status === "HIDDEN") throw conflict("Cette publication a été masquée par l'équipe MoveColis.");
  if (post.status !== status) await communityModel.setStatus(id, status);
  return { ...present(await communityModel.findById(id), user), myConversationId: null };
}

/** Auteur (ou équipe) : supprimer — la publication disparaît du fil, ses conversations restent */
export async function deletePost(id, user) {
  const post = await communityModel.findById(id);
  if (!post || post.status === "DELETED") throw notFound("Cette publication n'existe pas ou n'est plus disponible.");
  if (post.authorId !== user.id && !isAdmin(user)) throw forbidden("Seul l'auteur peut supprimer cette publication.");
  await communityModel.setStatus(id, "DELETED", { moderatorId: isAdmin(user) && post.authorId !== user.id ? user.id : null });
  return { ok: true };
}

/* ===================== Réponses (forum) ===================== */

export async function createReply(postId, body, user) {
  const post = await visiblePost(postId, user);
  if (post.status !== "PUBLISHED") {
    throw conflict(post.status === "CLOSED" ? "Cette publication est terminée : on ne peut plus y répondre." : "Cette publication a été masquée.");
  }
  const reply = await withTransaction(async (db) => {
    const created = await communityModel.createReply({ postId, authorId: user.id, body }, db);
    await communityModel.touch(postId, db);
    return created;
  });

  // Prévenir l'auteur et ceux qui ont déjà répondu (une notification par publication, mise à jour à chaque réponse)
  const followers = (await communityModel.listFollowerIds(postId)).filter((id) => id !== user.id);
  if (followers.length) {
    await notificationService.notifySafely(followers, {
      type: "COMMUNITY_REPLY",
      title: `Nouvelle réponse · ${clip(post.title, 80)}`,
      body: `${ownerDisplayName(user)} : ${body}`,
      link: paths.communityPost(postId),
      groupKey: notificationService.communityPostGroup(postId),
    });
  }
  return present(reply, user);
}

export async function deleteReply(replyId, user) {
  const reply = await communityModel.findReply(replyId);
  if (!reply || reply.status === "DELETED") throw notFound("Cette réponse n'existe pas ou n'est plus disponible.");
  if (reply.authorId !== user.id && !isAdmin(user)) throw forbidden("Seul l'auteur peut supprimer cette réponse.");
  await communityModel.setReplyStatus(replyId, "DELETED", { moderatorId: isAdmin(user) && reply.authorId !== user.id ? user.id : null });
  return { ok: true };
}

/* ===================== Contacter l'auteur (messagerie privée) ===================== */

/**
 * « Écrire à l'auteur » : ouvre (ou rouvre) la conversation privée du membre avec l'auteur de la publication et y
 * envoie son message. L'auteur est prévenu comme pour tout nouveau message. → { conversationId }
 */
export async function contactAuthor(postId, message, user) {
  const post = await visiblePost(postId, user);
  if (post.authorId === user.id) throw badRequest("C'est votre propre publication.");
  if (post.status !== "PUBLISHED") {
    throw conflict(post.status === "CLOSED" ? "Cette annonce est terminée." : "Cette publication a été masquée.");
  }
  const { id } = await conversationModel.findOrCreateForCommunity({ postId, memberId: user.id });
  await conversationService.sendMessage(id, { user, guestToken: null }, message);
  return { conversationId: id };
}

/* ===================== Signalements ===================== */

/** Signaler une publication ou une réponse : l'équipe est prévenue. Signaler deux fois ne change rien. */
export async function report({ postId = null, replyId = null, reason, details = null }, user) {
  let post;
  let authorId;
  if (replyId) {
    const reply = await communityModel.findReply(replyId);
    if (!reply || reply.status !== "PUBLISHED") throw notFound("Cette réponse n'existe pas ou n'est plus disponible.");
    post = await visiblePost(reply.postId, user);
    authorId = reply.authorId;
  } else {
    post = await visiblePost(postId, user);
    authorId = post.authorId;
  }
  if (authorId === user.id) throw badRequest("Vous ne pouvez pas signaler votre propre message.");

  const reportId = await communityModel.createReport({ postId: replyId ? null : postId, replyId, reporterId: user.id, reason, details });
  if (!reportId) return { ok: true, alreadyReported: true };

  const adminIds = await userModel.listAdminIds();
  await notificationService.notifySafely(adminIds, {
    type: "COMMUNITY_REPORT",
    title: `Signalement · ${COMMUNITY_REPORT_REASON_LABELS[reason]}`,
    body: `${replyId ? "Réponse sous" : "Publication"} « ${clip(post.title, 80)} »${details ? ` : ${details}` : ""}`,
    link: "/admin/communaute",
    groupKey: notificationService.COMMUNITY_REPORTS_GROUP,
  });
  return { ok: true, alreadyReported: false };
}

/* ===================== Équipe MoveColis : modération ===================== */

export async function listReports({ limit, offset }) {
  return { ...(await communityModel.listOpenReports({ limit, offset })), limit, offset };
}

/**
 * Publication : HIDE (masquée, signalements clos, auteur prévenu) · SHOW (de nouveau visible) ·
 * DISMISS (reste visible, signalements écartés)
 */
export async function moderatePost(id, action, admin) {
  const post = await communityModel.findById(id);
  if (!post || post.status === "DELETED") throw notFound("Cette publication n'existe pas ou n'est plus disponible.");

  if (action === "HIDE") {
    if (post.status !== "HIDDEN") await communityModel.setStatus(id, "HIDDEN", { moderatorId: admin.id });
    await communityModel.resolveReports({ postId: id }, "HIDDEN", admin.id);
    if (post.status !== "HIDDEN" && post.authorId !== admin.id) {
      await notificationService.notifySafely([post.authorId], {
        type: "COMMUNITY_MODERATION",
        title: "Publication masquée par l'équipe MoveColis",
        body: `« ${clip(post.title, 80)} » ne respecte pas les règles de la communauté. Écrivez-nous si c'est une erreur.`,
        link: paths.communityPost(id),
      });
    }
  } else if (action === "SHOW") {
    if (post.status === "HIDDEN") {
      await communityModel.setStatus(id, "PUBLISHED", { moderatorId: admin.id });
      if (post.authorId !== admin.id) {
        await notificationService.notifySafely([post.authorId], {
          type: "COMMUNITY_MODERATION",
          title: "Publication de nouveau visible",
          body: `« ${clip(post.title, 80)} » est de nouveau visible dans la communauté.`,
          link: paths.communityPost(id),
        });
      }
    }
    await communityModel.resolveReports({ postId: id }, "DISMISSED", admin.id);
  } else {
    await communityModel.resolveReports({ postId: id }, "DISMISSED", admin.id);
  }
  return { ...present(await communityModel.findById(id), admin), myConversationId: null };
}

/** Réponse : mêmes actions, sans notification à son auteur */
export async function moderateReply(id, action, admin) {
  const reply = await communityModel.findReply(id);
  if (!reply || reply.status === "DELETED") throw notFound("Cette réponse n'existe pas ou n'est plus disponible.");

  if (action === "HIDE") {
    if (reply.status !== "HIDDEN") await communityModel.setReplyStatus(id, "HIDDEN", { moderatorId: admin.id });
    await communityModel.resolveReports({ replyId: id }, "HIDDEN", admin.id);
  } else {
    if (action === "SHOW" && reply.status === "HIDDEN") {
      await communityModel.setReplyStatus(id, "PUBLISHED", { moderatorId: admin.id });
    }
    await communityModel.resolveReports({ replyId: id }, "DISMISSED", admin.id);
  }
  return present(await communityModel.findReply(id), admin);
}
