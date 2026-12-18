-- =========================================================
--  Migration 014 : espace « Communauté »
--  Annonces (billets à céder, cherche un voyageur, bons plans) et discussions. Lecture ouverte à tous ;
--  publier, répondre, contacter l'auteur et signaler demandent un compte. Tout est publié tout de suite :
--  l'équipe modère après coup (signalements, contenus masqués).
--  L'auteur d'une publication se contacte par la messagerie : conversation privée (community_post_id, member_id).
--    appliquée automatiquement au déploiement (npm run db:migrate)
-- =========================================================

DO $$ BEGIN
  CREATE TYPE community_category AS ENUM (
    'TICKET',           -- billet d'avion à céder
    'TRAVELER_WANTED',  -- cherche un voyageur (colis, documents)
    'DEAL',             -- bon plan : promo d'une compagnie, astuce visa, bagages, change…
    'DISCUSSION'        -- discussion libre, question, entraide
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_status AS ENUM (
    'PUBLISHED',  -- visible par tous
    'CLOSED',     -- annonce terminée par son auteur (billet cédé, voyageur trouvé) : visible, marquée comme terminée
    'HIDDEN',     -- masquée par l'équipe : visible seulement par son auteur et l'équipe
    'DELETED'     -- supprimée par son auteur
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------
-- Publications (annonces et discussions)
-- Trajet, date et prix : obligatoires pour un billet à céder, facultatifs ailleurs (vérifié par l'API)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS community_posts (
  id                SERIAL PRIMARY KEY,
  author_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category          community_category NOT NULL,
  title             VARCHAR(120) NOT NULL,
  body              TEXT NOT NULL,
  origin_city       VARCHAR(80),
  destination_city  VARCHAR(80),
  travel_date       DATE,                      -- date du vol (billet) ou date souhaitée (cherche un voyageur)
  price             NUMERIC(12,2),             -- prix demandé (billet) ou proposé (cherche un voyageur)
  currency          VARCHAR(3),
  status            community_status NOT NULL DEFAULT 'PUBLISHED',
  moderated_by      INT REFERENCES users(id) ON DELETE SET NULL,  -- dernier membre de l'équipe qui l'a masquée ou réaffichée
  moderated_at      TIMESTAMPTZ,
  last_activity_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),  -- publication ou dernière réponse : ordre du fil
  edited_at         TIMESTAMPTZ,                         -- dernière modification par son auteur (« modifiée »)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_community_posts_title CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  CONSTRAINT chk_community_posts_body  CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  CONSTRAINT chk_community_posts_price CHECK (price IS NULL OR price >= 0),
  CONSTRAINT chk_community_posts_currency CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_community_posts_price_currency CHECK ((price IS NULL) = (currency IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_community_posts_feed ON community_posts(last_activity_at DESC) WHERE status IN ('PUBLISHED', 'CLOSED');
CREATE INDEX IF NOT EXISTS idx_community_posts_category ON community_posts(category, last_activity_at DESC) WHERE status IN ('PUBLISHED', 'CLOSED');
CREATE INDEX IF NOT EXISTS idx_community_posts_author ON community_posts(author_id, created_at DESC);
DROP TRIGGER IF EXISTS trg_community_posts_updated_at ON community_posts;
CREATE TRIGGER trg_community_posts_updated_at BEFORE UPDATE ON community_posts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------
-- Réponses publiques sous une publication (forum)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS community_replies (
  id            BIGSERIAL PRIMARY KEY,
  post_id       INT NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body          TEXT NOT NULL,
  status        community_status NOT NULL DEFAULT 'PUBLISHED',
  moderated_by  INT REFERENCES users(id) ON DELETE SET NULL,
  moderated_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_community_replies_body CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  CONSTRAINT chk_community_replies_status CHECK (status <> 'CLOSED')  -- seule une publication se termine
);

CREATE INDEX IF NOT EXISTS idx_community_replies_post ON community_replies(post_id, id);
DROP TRIGGER IF EXISTS trg_community_replies_updated_at ON community_replies;
CREATE TRIGGER trg_community_replies_updated_at BEFORE UPDATE ON community_replies FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------
-- Signalements (arnaque, spam, propos choquants…) d'une publication OU d'une réponse
-- Traités par l'équipe : contenu masqué (HIDDEN) ou signalement écarté (DISMISSED)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS community_reports (
  id           SERIAL PRIMARY KEY,
  post_id      INT REFERENCES community_posts(id) ON DELETE CASCADE,
  reply_id     BIGINT REFERENCES community_replies(id) ON DELETE CASCADE,
  reporter_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       VARCHAR(20) NOT NULL,
  details      VARCHAR(500),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at  TIMESTAMPTZ,
  resolved_by  INT REFERENCES users(id) ON DELETE SET NULL,
  resolution   VARCHAR(20),

  CONSTRAINT chk_community_reports_target CHECK (num_nonnulls(post_id, reply_id) = 1),
  CONSTRAINT chk_community_reports_reason CHECK (reason IN ('SCAM', 'SPAM', 'OFFENSIVE', 'OTHER')),
  CONSTRAINT chk_community_reports_resolution CHECK (
    (resolved_at IS NULL AND resolution IS NULL) OR (resolved_at IS NOT NULL AND resolution IN ('HIDDEN', 'DISMISSED'))
  )
);

-- Un seul signalement en attente par personne et par contenu
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_reports_open_post
  ON community_reports(reporter_id, post_id) WHERE post_id IS NOT NULL AND resolved_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_reports_open_reply
  ON community_reports(reporter_id, reply_id) WHERE reply_id IS NOT NULL AND resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_community_reports_open ON community_reports(created_at) WHERE resolved_at IS NULL;

-- ---------------------------------------------------------
-- Messagerie : une conversation privée par publication et par membre qui contacte son auteur
-- (l'auteur est le « propriétaire », le membre qui écrit est le « client »)
-- ---------------------------------------------------------
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS community_post_id INT REFERENCES community_posts(id) ON DELETE CASCADE;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS member_id INT REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS chk_conversation_subject;
ALTER TABLE conversations ADD CONSTRAINT chk_conversation_subject
  CHECK (num_nonnulls(reservation_id, flight_order_id, community_post_id) = 1);
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS chk_conversation_member;
ALTER TABLE conversations ADD CONSTRAINT chk_conversation_member CHECK ((community_post_id IS NULL) = (member_id IS NULL));

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_community_member
  ON conversations(community_post_id, member_id) WHERE community_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_member ON conversations(member_id) WHERE member_id IS NOT NULL;

-- Notifications de la communauté
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'COMMUNITY_REPLY';       -- nouvelle réponse à une publication suivie
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'COMMUNITY_REPORT';      -- (admin) nouveau signalement
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'COMMUNITY_MODERATION';  -- (auteur) publication masquée ou réaffichée
