import { api } from "./client";

// Espace « Communauté » : lecture ouverte à tous, le reste demande un compte
export const communityApi = {
  // { category, q, mine, hidden, limit, offset } → { items, total }
  list: (params) => api.get("/community/posts", params),
  // Publication + myConversationId (conversation déjà ouverte avec son auteur)
  get: (id) => api.get(`/community/posts/${id}`),
  replies: (id, params) => api.get(`/community/posts/${id}/replies`, params),

  // Auteur
  create: (data) => api.post("/community/posts", data),
  update: (id, data) => api.put(`/community/posts/${id}`, data),
  setStatus: (id, status) => api.patch(`/community/posts/${id}/status`, { status }), // PUBLISHED | CLOSED
  remove: (id) => api.delete(`/community/posts/${id}`),

  // Réponses publiques
  reply: (id, body) => api.post(`/community/posts/${id}/replies`, { body }),
  removeReply: (replyId) => api.delete(`/community/replies/${replyId}`),

  // « Écrire à l'auteur » : conversation privée → { conversationId }
  contact: (id, message) => api.post(`/community/posts/${id}/contact`, { message }),

  // target = { postId } ou { replyId }
  report: (target, reason, details) => api.post("/community/reports", { ...target, reason, details }),

  /* ---------- Équipe MoveColis ---------- */
  listReports: (params) => api.get("/admin/community/reports", params),
  // action : HIDE (masquer) · SHOW (réafficher) · DISMISS (garder visible, signalements écartés)
  moderatePost: (id, action) => api.post(`/admin/community/posts/${id}/moderation`, { action }),
  moderateReply: (id, action) => api.post(`/admin/community/replies/${id}/moderation`, { action }),
};
