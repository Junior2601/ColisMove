import { Router } from "express";
import * as community from "../controllers/community.controller.js";
import { optionalAuth, requireUser } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { communityPostLimiter, communityReplyLimiter, communityReportLimiter } from "../middlewares/rateLimit.js";
import { idParam } from "../validators/common.js";
import {
  contactBody, listPostsQuery, postBody, postStatusBody, replyBody, repliesQuery, reportBody,
} from "../validators/community.validator.js";

const router = Router();

// Lecture ouverte à tous ; publier, répondre, contacter un auteur et signaler demandent un compte
router.use(optionalAuth);

// Community.jsx (fil, rubriques, recherche, « Mes publications ») et CommunityPost.jsx
router.get("/posts", validate({ query: listPostsQuery }), community.listPosts);
router.get("/posts/:id", validate({ params: idParam }), community.getPost);
router.get("/posts/:id/replies", validate({ params: idParam, query: repliesQuery }), community.listReplies);

// CommunityEditor.jsx : publier, modifier (auteur)
router.post("/posts", requireUser, communityPostLimiter, validate({ body: postBody }), community.createPost);
router.put("/posts/:id", requireUser, validate({ params: idParam, body: postBody }), community.updatePost);
// Auteur : terminer ou rouvrir, supprimer
router.patch("/posts/:id/status", requireUser, validate({ params: idParam, body: postStatusBody }), community.setPostStatus);
router.delete("/posts/:id", requireUser, validate({ params: idParam }), community.deletePost);

// Réponses publiques
router.post(
  "/posts/:id/replies",
  requireUser,
  communityReplyLimiter,
  validate({ params: idParam, body: replyBody }),
  community.createReply
);
router.delete("/replies/:id", requireUser, validate({ params: idParam }), community.deleteReply);

// « Écrire à l'auteur » : conversation privée dans la messagerie → { conversationId }
router.post(
  "/posts/:id/contact",
  requireUser,
  communityReplyLimiter,
  validate({ params: idParam, body: contactBody }),
  community.contactAuthor
);

// Signaler une publication ou une réponse (arnaque, spam…)
router.post("/reports", requireUser, communityReportLimiter, validate({ body: reportBody }), community.report);

export default router;
