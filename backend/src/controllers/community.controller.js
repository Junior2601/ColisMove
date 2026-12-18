import * as communityService from "../services/community.service.js";

// req.user : membre connecté, ou null pour un visiteur (lecture seule)

export async function listPosts(req, res) {
  res.json(await communityService.listPosts(req.valid.query, req.user));
}

export async function getPost(req, res) {
  res.json(await communityService.getPost(req.valid.params.id, req.user));
}

export async function listReplies(req, res) {
  res.json(await communityService.listReplies(req.valid.params.id, req.valid.query, req.user));
}

export async function createPost(req, res) {
  res.status(201).json(await communityService.createPost(req.valid.body, req.user));
}

export async function updatePost(req, res) {
  res.json(await communityService.updatePost(req.valid.params.id, req.valid.body, req.user));
}

export async function setPostStatus(req, res) {
  res.json(await communityService.setPostStatus(req.valid.params.id, req.valid.body.status, req.user));
}

export async function deletePost(req, res) {
  res.json(await communityService.deletePost(req.valid.params.id, req.user));
}

export async function createReply(req, res) {
  res.status(201).json(await communityService.createReply(req.valid.params.id, req.valid.body.body, req.user));
}

export async function deleteReply(req, res) {
  res.json(await communityService.deleteReply(req.valid.params.id, req.user));
}

export async function contactAuthor(req, res) {
  res.status(201).json(await communityService.contactAuthor(req.valid.params.id, req.valid.body.message, req.user));
}

export async function report(req, res) {
  res.status(201).json(await communityService.report(req.valid.body, req.user));
}

/* ---------- Équipe MoveColis ---------- */

export async function listReports(req, res) {
  res.json(await communityService.listReports(req.valid.query));
}

export async function moderatePost(req, res) {
  res.json(await communityService.moderatePost(req.valid.params.id, req.valid.body.action, req.user));
}

export async function moderateReply(req, res) {
  res.json(await communityService.moderateReply(req.valid.params.id, req.valid.body.action, req.user));
}
