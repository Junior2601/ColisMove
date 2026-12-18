import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Layout from "../../components/Layout";
import { CitySuggestions } from "../../components/RouteFields";
import { ErrorState, Field, Loader, Notice, btnPrimary, inputClass } from "../../components/ui";
import { errorMessage, fieldErrors } from "../../api/client";
import { communityApi } from "../../api/community";
import { layoutVariantFor, useAuth } from "../../context/AuthContext";
import { useApi } from "../../hooks/useApi";
import { COMMUNITY_CATEGORIES, COMMUNITY_CURRENCIES, categoryOf } from "../../lib/community";
import { decodeId, paths } from "../../lib/hashid";

const EMPTY = {
  category: "", title: "", body: "", originCity: "", destinationCity: "", travelDate: "", price: "", currency: "XOF",
};

// Date du jour de l'appareil, au format des champs <input type="date">
function localToday() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().slice(0, 10);
}

const formFromPost = (post) => ({
  category: post.category,
  title: post.title,
  body: post.body,
  originCity: post.originCity ?? "",
  destinationCity: post.destinationCity ?? "",
  travelDate: post.travelDate ?? "",
  price: post.price ?? "",
  currency: post.currency ?? "XOF",
});

const optional = (rule) => (rule === "optional" ? " (facultatif)" : "");

/* ===== Le formulaire (création ou modification) ===== */
function PostForm({ initial, postId }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const category = form.category ? categoryOf(form.category) : null;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (!category) {
      setErrors({ category: "Choisissez une rubrique." });
      return;
    }
    setSubmitting(true);
    setErrors({});
    setFormError(null);
    const payload = {
      category: form.category,
      title: form.title,
      body: form.body,
      ...(category.route && { originCity: form.originCity, destinationCity: form.destinationCity }),
      ...(category.date && { travelDate: form.travelDate }),
      ...(category.price && { price: form.price === "" ? null : Number(form.price), currency: form.currency }),
    };
    try {
      const saved = postId ? await communityApi.update(postId, payload) : await communityApi.create(payload);
      navigate(paths.communityPost(saved.id), { replace: true, state: postId ? undefined : { justPublished: true } });
    } catch (err) {
      const byField = fieldErrors(err);
      setErrors(byField);
      if (Object.keys(byField).length === 0) setFormError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {/* ===== Rubrique ===== */}
      <fieldset className="mb-4">
        <legend className="block text-[13px] font-bold mb-1.5">Rubrique</legend>
        <div className="grid grid-cols-2 gap-2">
          {COMMUNITY_CATEGORIES.map((c) => {
            const active = form.category === c.key;
            return (
              <button key={c.key} type="button" aria-pressed={active}
                onClick={() => setForm((f) => ({ ...f, category: c.key }))}
                className={`text-left border rounded-xl px-3 py-3 transition ${
                  active ? "border-ink bg-surface ring-1 ring-ink" : "border-line bg-white hover:border-ink"
                }`}>
                <c.icon size={19} className={active ? "text-primary" : "text-muted"} />
                <span className="block font-bold text-sm mt-1.5">{c.single}</span>
                <span className="block text-xs text-muted mt-0.5 leading-snug">{c.description}</span>
              </button>
            );
          })}
        </div>
        {errors.category && <div role="alert" className="text-xs text-danger font-semibold mt-1.5">{errors.category}</div>}
      </fieldset>

      {category?.key === "TICKET" && (
        <Notice tone="warn">
          Un billet est nominatif : indiquez la compagnie et si le changement de nom est possible (et à quel prix).
        </Notice>
      )}

      <Field label="Titre" error={errors.title}>
        <input value={form.title} onChange={set("title")} maxLength={120} required className={inputClass}
          placeholder={category?.key === "TICKET" ? "Ex. Billet Moscou → Abidjan du 15 janvier" : "Un titre court et clair"} />
      </Field>

      {/* ===== Trajet, date, prix (selon la rubrique) ===== */}
      {category?.route && (
        <div className="grid grid-cols-2 gap-x-2">
          <Field label={`Départ${optional(category.route)}`} error={errors.originCity}>
            <input value={form.originCity} onChange={set("originCity")} list="movecolis-cities" maxLength={80}
              placeholder="Ex. Moscou" className={inputClass} />
          </Field>
          <Field label={`Arrivée${optional(category.route)}`} error={errors.destinationCity}>
            <input value={form.destinationCity} onChange={set("destinationCity")} list="movecolis-cities" maxLength={80}
              placeholder="Ex. Abidjan" className={inputClass} />
          </Field>
        </div>
      )}
      {category?.date && (
        <Field label={`${category.key === "TICKET" ? "Date du vol" : "Date"}${optional(category.date)}`} error={errors.travelDate}>
          <input type="date" value={form.travelDate} onChange={set("travelDate")} min={localToday()} className={inputClass} />
        </Field>
      )}
      {category?.price && (
        <Field label={`${category.priceLabel}${optional(category.price)}`} error={errors.price ?? errors.currency}
          hint="XOF et XAF = francs CFA.">
          <div className="flex gap-2">
            <input type="number" min="0" step="any" inputMode="decimal" value={form.price} onChange={set("price")}
              placeholder="Ex. 250000" className={`${inputClass} min-w-0`} />
            <select value={form.currency} onChange={set("currency")} aria-label="Devise" className={`${inputClass} w-auto! px-2.5!`}>
              {COMMUNITY_CURRENCIES.map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </select>
          </div>
        </Field>
      )}

      <Field label="Votre message" error={errors.body}
        hint="Ne mettez ni téléphone ni adresse : les membres vous écrivent dans la messagerie MoveColis.">
        <textarea value={form.body} onChange={set("body")} maxLength={4000} rows={6} required
          className={`${inputClass} resize-y min-h-36`}
          placeholder={
            category?.key === "TICKET"
              ? "Compagnie, horaires, bagages compris, raison de la vente…"
              : category?.key === "TRAVELER_WANTED"
                ? "Ce que vous envoyez (poids, taille), quand, et où le remettre…"
                : "Écrivez ici…"
          } />
      </Field>

      {formError && <Notice tone="danger">{formError}</Notice>}

      <button type="submit" disabled={submitting} className={`${btnPrimary} w-full mt-1`}>
        {submitting ? "Enregistrement…" : postId ? "Enregistrer les modifications" : "Publier"}
      </button>
      <p className="text-xs text-muted text-center mt-3">
        En publiant, vous acceptez les{" "}
        <Link to="/cgu#communaute" className="font-bold underline">règles de la communauté</Link>. Votre prénom et
        l'initiale de votre nom sont visibles de tous.
      </p>
      <CitySuggestions />
    </form>
  );
}

/* ===== Modification : chargée, puis réservée à l'auteur ===== */
function EditPost({ id }) {
  const { data: post, error, reload } = useApi(() => communityApi.get(id), [id]);
  if (error) {
    return error.status === 404 ? (
      <Notice tone="warn">Cette publication n'existe pas ou n'est plus disponible.</Notice>
    ) : (
      <ErrorState error={error} onRetry={reload} />
    );
  }
  if (!post) return <Loader />;
  if (!post.mine) return <Notice tone="warn">Seul l'auteur peut modifier cette publication.</Notice>;
  return <PostForm initial={formFromPost(post)} postId={id} />;
}

export default function CommunityEditor() {
  const { user } = useAuth();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const editing = params.id !== undefined;
  const id = editing ? decodeId(params.id) : null;
  const preselected = COMMUNITY_CATEGORIES.find((c) => c.slug === searchParams.get("rubrique"))?.key ?? "";

  return (
    <Layout variant={layoutVariantFor(user)}>
      <div className="max-w-2xl mx-auto pb-8">
        <Link to={editing && id ? paths.communityPost(id) : "/communaute"}
          className="inline-flex items-center gap-1.5 font-semibold underline text-sm mt-3 p-2 -ml-2">
          <ArrowLeft size={16} /> {editing ? "Retour à la publication" : "Communauté"}
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight mt-1 mb-4">
          {editing ? "Modifier la publication" : "Publier dans la communauté"}
        </h1>
        {editing ? (
          id ? <EditPost id={id} /> : <Notice tone="warn">Ce lien n'est pas valide.</Notice>
        ) : (
          <PostForm initial={{ ...EMPTY, category: preselected }} postId={null} />
        )}
      </div>
    </Layout>
  );
}
