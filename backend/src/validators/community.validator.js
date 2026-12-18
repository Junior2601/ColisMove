import { z } from "zod";
import { nullableField, pagination, queryBoolean, searchQuery } from "./common.js";
import { COMMUNITY_CATEGORIES, COMMUNITY_REPORT_REASONS, COMMUNITY_ROUTE_CATEGORIES } from "../config/constants.js";

const city = z.string().trim().min(2, "Nom de ville trop court.").max(80, "Nom de ville trop long.");
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Devise sur 3 lettres (XOF, RUB, EUR…).");
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Date invalide.");
const postId = z.coerce.number().int().positive().max(2147483647);

/**
 * Publication (création ou modification complète). Selon la rubrique :
 *  - billet à céder      : trajet, date du vol et prix obligatoires
 *  - cherche un voyageur : trajet obligatoire ; date et récompense facultatives
 *  - bon plan            : trajet, date et prix facultatifs
 *  - discussion          : ni trajet, ni date, ni prix (ignorés)
 */
export const postBody = z
  .object({
    category: z.enum(COMMUNITY_CATEGORIES, { errorMap: () => ({ message: "Choisissez une rubrique." }) }),
    title: z.string().trim().min(3, "Titre trop court (3 caractères au moins).").max(120, "Titre trop long (120 caractères au plus)."),
    body: z.string().trim().min(1, "Écrivez votre message.").max(4000, "Message trop long (4000 caractères au plus)."),
    originCity: nullableField(city),
    destinationCity: nullableField(city),
    travelDate: nullableField(isoDate),
    price: nullableField(z.coerce.number().min(0, "Le prix ne peut pas être négatif.").max(9_999_999_999, "Prix trop élevé.")),
    currency: nullableField(currency),
  })
  .superRefine((data, ctx) => {
    const issue = (field, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    if (COMMUNITY_ROUTE_CATEGORIES.includes(data.category)) {
      if (!data.originCity) issue("originCity", "Ville de départ obligatoire.");
      if (!data.destinationCity) issue("destinationCity", "Ville d'arrivée obligatoire.");
    }
    if (data.category === "TICKET") {
      if (!data.travelDate) issue("travelDate", "Date du vol obligatoire.");
      if (data.price == null) issue("price", "Indiquez le prix demandé.");
    }
    if (data.category !== "DISCUSSION") {
      if (data.originCity && data.destinationCity && data.originCity.toLowerCase() === data.destinationCity.toLowerCase()) {
        issue("destinationCity", "Les villes de départ et d'arrivée doivent être différentes.");
      }
      if (data.price != null && !data.currency) issue("currency", "Choisissez la devise.");
    }
  })
  .transform((data) => {
    const discussion = data.category === "DISCUSSION";
    const price = discussion ? null : data.price ?? null;
    return {
      category: data.category,
      title: data.title,
      body: data.body,
      originCity: discussion ? null : data.originCity ?? null,
      destinationCity: discussion ? null : data.destinationCity ?? null,
      travelDate: discussion ? null : data.travelDate ?? null,
      price,
      currency: price == null ? null : data.currency,
    };
  });

export const listPostsQuery = z.object({
  category: z.enum(COMMUNITY_CATEGORIES).optional(),
  q: searchQuery,
  mine: queryBoolean, // mes publications (toutes, masquées comprises)
  hidden: queryBoolean, // admin : publications masquées par l'équipe
  ...pagination,
});

export const repliesQuery = z.object({ ...pagination });

// Auteur : terminer l'annonce (billet cédé, voyageur trouvé, question résolue) ou la rouvrir
export const postStatusBody = z.object({
  status: z.enum(["PUBLISHED", "CLOSED"]),
});

export const replyBody = z.object({
  body: z.string().trim().min(1, "Écrivez votre réponse.").max(2000, "Réponse trop longue (2000 caractères au plus)."),
});

// Premier message privé à l'auteur d'une publication (ouvre ou rouvre la conversation)
export const contactBody = z.object({
  message: z.string().trim().min(1, "Écrivez votre message.").max(2000, "Message trop long (2000 caractères au plus)."),
});

export const reportBody = z
  .object({
    postId: postId.optional(),
    replyId: z.coerce.number().int().positive().optional(),
    reason: z.enum(COMMUNITY_REPORT_REASONS, { errorMap: () => ({ message: "Choisissez une raison." }) }),
    details: nullableField(z.string().trim().max(500, "500 caractères au plus.")),
  })
  .refine((data) => Boolean(data.postId) !== Boolean(data.replyId), "Signalez une publication OU une réponse.");

/* ---------- Équipe MoveColis ---------- */

export const reportsQuery = z.object({ ...pagination });

// HIDE : masquer (signalements clos) · SHOW : réafficher · DISMISS : garder visible, signalements écartés
export const moderationBody = z.object({
  action: z.enum(["HIDE", "SHOW", "DISMISS"]),
});
