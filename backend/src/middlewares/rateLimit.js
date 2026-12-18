import { rateLimit } from "express-rate-limit";

/*
 * Limite le nombre de requêtes par adresse IP sur les routes sensibles.
 * Derrière Caddy, la vraie IP du visiteur est lue grâce à app.set("trust proxy", 1).
 */
const limiter = (windowMinutes, limit, error) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error },
  });

// Connexion : 10 tentatives / 15 min (empêche de deviner les mots de passe)
export const loginLimiter = limiter(15, 10, "Trop de tentatives de connexion. Réessayez dans 15 minutes.");

// Inscription : 5 comptes / heure par IP
export const registerLimiter = limiter(60, 5, "Trop d'inscriptions depuis cette connexion. Réessayez plus tard.");

// Réservations : 10 / heure par IP (évite qu'un visiteur bloque tous les kilos d'un voyage)
export const reservationLimiter = limiter(60, 10, "Trop de réservations depuis cette connexion. Réessayez plus tard.");

// Billets d'avion : 300 recherches / 15 min par IP (l'autocomplétion des villes en fait plusieurs par recherche)
export const flightSearchLimiter = limiter(15, 300, "Trop de recherches de billets. Réessayez dans quelques minutes.");

// Suivi d'un colis (/suivi/MC-20261124-XXXX) : 60 / 15 min par IP (empêche d'essayer les codes en série)
export const trackingLimiter = limiter(15, 60, "Trop de recherches de suivi. Réessayez dans quelques minutes.");

// Communauté : 10 publications / heure, 60 réponses ou prises de contact / heure, 20 signalements / heure par IP
export const communityPostLimiter = limiter(60, 10, "Trop de publications depuis cette connexion. Réessayez dans une heure.");
export const communityReplyLimiter = limiter(60, 60, "Trop de messages depuis cette connexion. Réessayez plus tard.");
export const communityReportLimiter = limiter(60, 20, "Trop de signalements depuis cette connexion. Réessayez plus tard.");

// Mot de passe oublié : 5 demandes / heure par IP (évite d'inonder une boîte mail)
export const forgotPasswordLimiter = limiter(60, 5, "Trop de demandes. Réessayez dans une heure.");

// Réinitialisation : 20 essais / heure par IP
export const resetPasswordLimiter = limiter(60, 20, "Trop de tentatives. Réessayez plus tard.");
