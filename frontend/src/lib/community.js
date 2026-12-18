// =========================================================
//  Espace « Communauté » : rubriques, statuts, signalements
//  (mêmes clés que backend/src/config/constants.js)
// =========================================================

import { BadgePercent, MessagesSquare, PackageSearch, Ticket } from "lucide-react";
import { formatMoney, formatTripDate } from "./format";

/**
 * slug : dans l'URL du fil (/communaute?rubrique=billets)
 * label : pastille du fil · single : badge d'une publication · route / price : champs du formulaire
 */
export const COMMUNITY_CATEGORIES = [
  {
    key: "TICKET",
    slug: "billets",
    label: "Billets à céder",
    single: "Billet à céder",
    icon: Ticket,
    description: "Un billet que vous ne pouvez plus utiliser, à prix réduit.",
    route: "required",
    date: "required",
    price: "required",
    priceLabel: "Prix demandé",
  },
  {
    key: "TRAVELER_WANTED",
    slug: "voyageurs",
    label: "Cherche un voyageur",
    single: "Cherche un voyageur",
    icon: PackageSearch,
    description: "Un colis à envoyer : trouvez quelqu'un qui fait le trajet.",
    route: "required",
    date: "optional",
    price: "optional",
    priceLabel: "Récompense proposée",
  },
  {
    key: "DEAL",
    slug: "bons-plans",
    label: "Bons plans",
    single: "Bon plan",
    icon: BadgePercent,
    description: "Promo d'une compagnie, astuce pour voyager moins cher.",
    route: "optional",
    date: "optional",
    price: "optional",
    priceLabel: "Prix",
  },
  {
    key: "DISCUSSION",
    slug: "discussions",
    label: "Discussions",
    single: "Discussion",
    icon: MessagesSquare,
    description: "Questions, conseils, retours d'expérience.",
    route: null,
    date: null,
    price: null,
  },
];

export const categoryOf = (key) => COMMUNITY_CATEGORIES.find((c) => c.key === key) ?? COMMUNITY_CATEGORIES[3];

export const COMMUNITY_POST_STATUS = {
  PUBLISHED: { label: "En ligne", tone: "success" },
  CLOSED: { label: "Terminé", tone: "pending" },
  HIDDEN: { label: "Masqué", tone: "danger" },
  DELETED: { label: "Supprimé", tone: "danger" },
};

export const COMMUNITY_REPORT_REASONS = [
  { key: "SCAM", label: "Arnaque ou fausse annonce" },
  { key: "SPAM", label: "Spam ou publicité" },
  { key: "OFFENSIVE", label: "Propos choquants" },
  { key: "OTHER", label: "Autre raison" },
];

export const reportReasonLabel = (key) => COMMUNITY_REPORT_REASONS.find((r) => r.key === key)?.label ?? key;

export const COMMUNITY_CURRENCIES = ["XOF", "XAF", "EUR", "RUB", "USD"];

// "Paris → Abidjan", "→ Abidjan", "Paris →", ou null
export function postRouteLabel(post) {
  if (!post.originCity && !post.destinationCity) return null;
  return [post.originCity, post.destinationCity].map((city) => city ?? "…").join(" → ");
}

// "2027-01-07" → "Jeu. 7 janv."
export const postDateLabel = (post) => (post.travelDate ? formatTripDate(`${post.travelDate}T00:00`) : null);

export const postPriceLabel = (post) => (post.price != null ? formatMoney(post.price, post.currency) : null);
