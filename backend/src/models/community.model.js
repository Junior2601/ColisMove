import { pool } from "../config/db.js";
import { ownerDisplayName } from "../utils/names.js";
import { buildSetClause, likePattern } from "../utils/sql.js";

/*
 * Espace Communauté : publications (annonces et discussions), réponses publiques et signalements.
 * Statuts : PUBLISHED et CLOSED visibles par tous · HIDDEN (masquée par l'équipe) visible par son auteur et l'équipe ·
 * DELETED (supprimée par son auteur) visible par personne.
 */
export const VISIBLE_STATUSES = ["PUBLISHED", "CLOSED"];

// Nom affiché d'un membre : « Serge B. », ou « MoveColis » pour l'équipe
const authorOf = (row) => ({
  name: ownerDisplayName({ firstName: row.author_first_name, lastName: row.author_last_name, role: row.author_role }),
  role: row.author_role,
});

/* ===================== Publications ===================== */

const POST_COLUMNS = `
  p.id, p.author_id, p.category, p.title, p.body, p.origin_city, p.destination_city,
  to_char(p.travel_date, 'YYYY-MM-DD') AS travel_date, p.price, p.currency, p.status, p.moderated_at,
  p.last_activity_at, p.edited_at, p.created_at,
  u.first_name AS author_first_name, u.last_name AS author_last_name, u.role AS author_role,
  (SELECT COUNT(*) FROM community_replies cr WHERE cr.post_id = p.id AND cr.status = 'PUBLISHED') AS reply_count`;

export function toPost(row) {
  if (!row) return null;
  return {
    id: row.id,
    authorId: row.author_id, // interne : le service le remplace par « mine » avant l'envoi
    category: row.category,
    title: row.title,
    body: row.body,
    originCity: row.origin_city,
    destinationCity: row.destination_city,
    travelDate: row.travel_date, // "2026-12-24" (jour, sans heure)
    price: row.price,
    currency: row.currency,
    status: row.status,
    author: authorOf(row),
    replyCount: row.reply_count,
    lastActivityAt: row.last_activity_at,
    editedAt: row.edited_at,
    moderatedAt: row.moderated_at,
    createdAt: row.created_at,
  };
}

/**
 * Fil des publications, les plus actives en premier (annonces terminées après les autres).
 * statuses : statuts affichés · authorId : publications d'un membre (« Mes publications »)
 */
export async function list({ statuses, category = null, q = null, authorId = null, limit, offset }, db = pool) {
  const { rows } = await db.query(
    `SELECT ${POST_COLUMNS}, COUNT(*) OVER () AS total_count
     FROM community_posts p
     JOIN users u ON u.id = p.author_id
     WHERE p.status = ANY($1::community_status[])
       AND ($2::community_category IS NULL OR p.category = $2)
       AND ($3::text IS NULL OR p.title ILIKE $3 OR p.body ILIKE $3 OR p.origin_city ILIKE $3 OR p.destination_city ILIKE $3)
       AND ($4::int IS NULL OR p.author_id = $4)
     ORDER BY (p.status = 'CLOSED'), p.last_activity_at DESC, p.id DESC
     LIMIT $5 OFFSET $6`,
    [statuses, category, likePattern(q), authorId, limit, offset]
  );
  return { items: rows.map(toPost), total: rows[0]?.total_count ?? 0 };
}

export async function findById(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${POST_COLUMNS} FROM community_posts p JOIN users u ON u.id = p.author_id WHERE p.id = $1`,
    [id]
  );
  return toPost(rows[0]);
}

export async function create(
  { authorId, category, title, body, originCity = null, destinationCity = null, travelDate = null, price = null, currency = null },
  db = pool
) {
  const { rows } = await db.query(
    `INSERT INTO community_posts (author_id, category, title, body, origin_city, destination_city, travel_date, price, currency)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [authorId, category, title, body, originCity, destinationCity, travelDate, price, currency]
  );
  return rows[0].id;
}

// Champs modifiables par l'auteur (liste blanche : aucun nom de colonne ne vient de la requête)
const EDITABLE_COLUMNS = {
  category: "category",
  title: "title",
  body: "body",
  originCity: "origin_city",
  destinationCity: "destination_city",
  travelDate: "travel_date",
  price: "price",
  currency: "currency",
};

export async function update(id, fields, db = pool) {
  const { sql, values } = buildSetClause(fields, EDITABLE_COLUMNS);
  if (!sql) return;
  await db.query(`UPDATE community_posts SET ${sql}, edited_at = NOW() WHERE id = $${values.length + 1}`, [...values, id]);
}

/** Statut changé par l'auteur (terminer, rouvrir, supprimer) ou par l'équipe (moderatorId : masquer, réafficher) */
export async function setStatus(id, status, { moderatorId = null } = {}, db = pool) {
  await db.query(
    `UPDATE community_posts
     SET status = $2,
         moderated_by = CASE WHEN $3::int IS NULL THEN moderated_by ELSE $3 END,
         moderated_at = CASE WHEN $3::int IS NULL THEN moderated_at ELSE NOW() END
     WHERE id = $1`,
    [id, status, moderatorId]
  );
}

// Nouvelle réponse : la publication remonte en tête du fil
export async function touch(id, db = pool) {
  await db.query(`UPDATE community_posts SET last_activity_at = NOW() WHERE id = $1`, [id]);
}

/** Personnes qui suivent une publication : son auteur et ceux qui y ont répondu */
export async function listFollowerIds(postId, db = pool) {
  const { rows } = await db.query(
    `SELECT author_id AS id FROM community_posts WHERE id = $1
     UNION
     SELECT author_id FROM community_replies WHERE post_id = $1 AND status = 'PUBLISHED'`,
    [postId]
  );
  return rows.map((row) => row.id);
}

/* ===================== Réponses ===================== */

const REPLY_COLUMNS = `r.id, r.post_id, r.author_id, r.body, r.status, r.created_at,
  u.first_name AS author_first_name, u.last_name AS author_last_name, u.role AS author_role`;

export function toReply(row) {
  if (!row) return null;
  return {
    id: row.id,
    postId: row.post_id,
    authorId: row.author_id, // interne (voir toPost)
    body: row.body,
    status: row.status,
    author: authorOf(row),
    createdAt: row.created_at,
  };
}

// Réponses d'une publication, de la plus ancienne à la plus récente
export async function listReplies(postId, { statuses, limit, offset }, db = pool) {
  const { rows } = await db.query(
    `SELECT ${REPLY_COLUMNS}, COUNT(*) OVER () AS total_count
     FROM community_replies r
     JOIN users u ON u.id = r.author_id
     WHERE r.post_id = $1 AND r.status = ANY($2::community_status[])
     ORDER BY r.id
     LIMIT $3 OFFSET $4`,
    [postId, statuses, limit, offset]
  );
  return { items: rows.map(toReply), total: rows[0]?.total_count ?? 0 };
}

export async function findReply(id, db = pool) {
  const { rows } = await db.query(
    `SELECT ${REPLY_COLUMNS} FROM community_replies r JOIN users u ON u.id = r.author_id WHERE r.id = $1`,
    [id]
  );
  return toReply(rows[0]);
}

export async function createReply({ postId, authorId, body }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO community_replies (post_id, author_id, body) VALUES ($1, $2, $3) RETURNING id`,
    [postId, authorId, body]
  );
  return findReply(rows[0].id, db);
}

export async function setReplyStatus(id, status, { moderatorId = null } = {}, db = pool) {
  await db.query(
    `UPDATE community_replies
     SET status = $2,
         moderated_by = CASE WHEN $3::int IS NULL THEN moderated_by ELSE $3 END,
         moderated_at = CASE WHEN $3::int IS NULL THEN moderated_at ELSE NOW() END
     WHERE id = $1`,
    [id, status, moderatorId]
  );
}

/* ===================== Signalements ===================== */

/** Nouveau signalement → son id ; null si cette personne a déjà signalé ce contenu (en attente de traitement) */
export async function createReport({ postId = null, replyId = null, reporterId, reason, details = null }, db = pool) {
  const { rows } = await db.query(
    `INSERT INTO community_reports (post_id, reply_id, reporter_id, reason, details)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [postId, replyId, reporterId, reason, details]
  );
  return rows[0]?.id ?? null;
}

/**
 * Contenus signalés en attente (un élément par publication ou réponse), le plus récemment signalé en premier :
 * nombre de signalements, raisons, derniers commentaires, contenu et auteur.
 */
export async function listOpenReports({ limit, offset }, db = pool) {
  const { rows } = await db.query(
    `WITH open AS (
       SELECT cr.post_id, cr.reply_id, COUNT(*) AS report_count, MAX(cr.created_at) AS last_reported_at,
              array_agg(DISTINCT cr.reason) AS reasons,
              (array_agg(cr.details ORDER BY cr.created_at DESC) FILTER (WHERE cr.details IS NOT NULL))[1:3] AS details
       FROM community_reports cr
       WHERE cr.resolved_at IS NULL
       GROUP BY cr.post_id, cr.reply_id
     )
     SELECT o.*, COUNT(*) OVER () AS total_count,
            p.id AS target_post_id, p.title AS post_title, p.category AS post_category, p.status AS post_status,
            p.body AS post_body, r.body AS reply_body, r.status AS reply_status,
            a.first_name AS author_first_name, a.last_name AS author_last_name, a.role AS author_role
     FROM open o
     LEFT JOIN community_replies r ON r.id = o.reply_id
     JOIN community_posts p ON p.id = COALESCE(o.post_id, r.post_id)
     JOIN users a ON a.id = CASE WHEN o.reply_id IS NULL THEN p.author_id ELSE r.author_id END
     -- Contenu supprimé depuis (par son auteur ou l'équipe) : plus rien à modérer
     WHERE p.status <> 'DELETED' AND (r.id IS NULL OR r.status <> 'DELETED')
     ORDER BY o.last_reported_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return {
    items: rows.map((row) => ({
      target: row.reply_id ? "REPLY" : "POST",
      postId: row.target_post_id,
      replyId: row.reply_id,
      post: { id: row.target_post_id, title: row.post_title, category: row.post_category, status: row.post_status },
      body: row.reply_id ? row.reply_body : row.post_body,
      status: row.reply_id ? row.reply_status : row.post_status,
      author: authorOf(row),
      reportCount: row.report_count,
      reasons: row.reasons,
      details: row.details ?? [],
      lastReportedAt: row.last_reported_at,
    })),
    total: rows[0]?.total_count ?? 0,
  };
}

/** Nombre de contenus signalés en attente (tableau de bord de l'admin) */
export async function countOpenReports(db = pool) {
  const { rows } = await db.query(
    `SELECT COUNT(DISTINCT (cr.post_id, cr.reply_id)) AS count
     FROM community_reports cr
     LEFT JOIN community_replies r ON r.id = cr.reply_id
     JOIN community_posts p ON p.id = COALESCE(cr.post_id, r.post_id)
     WHERE cr.resolved_at IS NULL AND p.status <> 'DELETED' AND (r.id IS NULL OR r.status <> 'DELETED')`
  );
  return rows[0].count;
}

/** Clôt les signalements en attente d'un contenu : HIDDEN (contenu masqué) ou DISMISSED (rien d'anormal) */
export async function resolveReports({ postId = null, replyId = null }, resolution, resolvedBy, db = pool) {
  const { rowCount } = await db.query(
    `UPDATE community_reports SET resolved_at = NOW(), resolved_by = $3, resolution = $4
     WHERE resolved_at IS NULL
       AND (($1::int IS NOT NULL AND post_id = $1) OR ($2::bigint IS NOT NULL AND reply_id = $2))`,
    [postId, replyId, resolvedBy, resolution]
  );
  return rowCount;
}
