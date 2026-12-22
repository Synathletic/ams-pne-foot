/* Groupes de travail (staff) : fiche club + classement automatique.
   Chargé après app.js et equipe.js. Seuils proposés, à valider par le staff médical. */
const SEUILS_GROUPES = { minutesA14j: 270, minutesB28j: 90, fraicheurJours: 10, douleurBienEtre: 2, joursDouleur: 3 };
const DEF_GROUPES = [
  ["medical", "Avis médical", "niv-rouge", "Blessure ou douleur signalée : avis médical avant toute charge."],
  ["inconnu", "À renseigner", "niv-jaune", "Pas de fiche club, ou fiche trop ancienne."],
  ["A", "A : récupérer", "niv-orange", "Très sollicité : peu de volume."],
  ["B", "B : compléter", "niv-jaune", "Peu exposé : compléments progressifs."],
  ["C", "C : programme normal", "", "Programme collectif."]
];

function joursEntre(d1, d2) { return Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000); }

/* fiche = dernière fiche club du joueur (ou undefined) ; douleur = bien-être récent avec douleur marquée (ou undefined) */
function classerJoueur(fiche, douleur, aujourdhui) {
  const S = SEUILS_GROUPES;
  if (fiche && fiche.blessure) return ["medical", "Blessure ou douleur signalée le " + dateFr(fiche.date)];
  if (douleur) return ["medical", "Douleur déclarée dans le bien-être du " + dateFr(douleur.date)];
  if (!fiche) return ["inconnu", "Aucune fiche club"];
  if (joursEntre(fiche.date, aujourdhui) > S.fraicheurJours) return ["inconnu", "Fiche du " + dateFr(fiche.date) + " : à actualiser"];
  const m = fiche.minutes_14j + " min sur 14 j, " + fiche.minutes_28j + " min sur 28 j";
  if (fiche.minutes_14j >= S.minutesA14j) return ["A", m];
  if (fiche.minutes_28j < S.minutesB28j) return ["B", m];
  return ["C", m];
}

async function ecranGroupes(profilStaff) {
  racine.replaceChildren();
  const zone = el("div", {}, [el("p", { class: "petit", text: "Chargement…" })]);
  racine.append(
    enTete("Groupes", demarrer),
    el("section", { class: "carte" }, [
      el("p", { class: "petit", text: "Classement automatique à partir de la dernière fiche club et du bien-être des " + SEUILS_GROUPES.joursDouleur + " derniers jours. Seuils proposés, à valider par le staff médical. Touche un joueur pour saisir sa fiche club." })
    ]),
    zone, signature()
  );
  window.scrollTo(0, 0);
  try {
    const aujourdhui = dateLocale();
    const depuis = new Date(); depuis.setDate(depuis.getDate() - (SEUILS_GROUPES.joursDouleur - 1));
    const [rp, rf, rb] = await Promise.all([
      sb.from("profiles").select("id, nom, club, poste, consentement_at").eq("role", "athlete").order("nom"),
      sb.from("fiches_club").select("athlete_id, date, minutes_14j, minutes_28j, blessure, commentaire").order("date", { ascending: false }),
      sb.from("bien_etre").select("athlete_id, date, douleurs").gte("date", dateLocale(depuis)).lte("douleurs", SEUILS_GROUPES.douleurBienEtre).order("date", { ascending: false })
    ]);
    for (const r of [rp, rf, rb]) if (r.error) throw r.error;
    const groupes = Object.fromEntries(DEF_GROUPES.map(([k]) => [k, []]));
    for (const a of (rp.data || []).filter((x) => x.consentement_at)) {
      const fiche = (rf.data || []).find((f) => f.athlete_id === a.id);
      const douleur = (rb.data || []).find((b) => b.athlete_id === a.id);
      const [k, raison] = classerJoueur(fiche, douleur, aujourdhui);
      groupes[k].push({ a, fiche, raison });
    }
    zone.replaceChildren(...DEF_GROUPES.map(([k, titre, niveau, consigne]) => el("section", { class: "carte" }, [
      el("h2", { text: titre + " (" + groupes[k].length + ")" }),
      el("p", { class: "petit", text: consigne }),
      ...groupes[k].map(({ a, fiche, raison }) => el("button", { class: "ligne-athlete " + niveau, type: "button", onclick: () => ecranFicheClub(profilStaff, a, fiche) }, [
        el("div", { class: "ligne-haut" }, [el("strong", { text: a.nom || "Sans nom" }), el("span", { class: "petit", text: [a.poste, a.club].filter(Boolean).join(" · ") })]),
        el("div", { class: "petit", text: raison }),
        fiche && fiche.commentaire ? el("div", { class: "petit", text: "Note : " + fiche.commentaire }) : ""
      ]))
    ])));
  } catch (err) { zone.replaceChildren(el("p", { class: "petit", text: messageErreur(err) })); }
}

function ecranFicheClub(profilStaff, a, ancienne) {
  racine.replaceChildren();
  const champDate = el("input", { type: "date", id: "fc-date", value: dateLocale(), max: dateLocale() });
  const nombre = (id, max) => el("input", { id, type: "number", inputmode: "numeric", min: "0", max: String(max) });
  const m14 = nombre("fc-m14", 2000), m28 = nombre("fc-m28", 4000);
  const blessure = el("select", { id: "fc-bless" }, optionsListe([["non", "Non"], ["oui", "Oui"]], "Choisis Oui ou Non"));
  const note = el("input", { id: "fc-note", type: "text", maxlength: "300", placeholder: "Facultatif" });
  const bouton = el("button", { class: "btn", type: "button", text: "Enregistrer la fiche" });
  racine.append(
    enTete("Fiche club", () => ecranGroupes(profilStaff)),
    el("section", { class: "carte" }, [
      el("h2", { text: a.nom || "Sans nom" }),
      el("p", { class: "petit", text: ancienne ? "Dernière fiche : " + dateFr(ancienne.date) + " (" + ancienne.minutes_14j + " / " + ancienne.minutes_28j + " min, blessure : " + (ancienne.blessure ? "oui" : "non") + ")." : "Première fiche de ce joueur." }),
      el("label", { for: "fc-date", text: "Date de l'information" }), champDate,
      el("label", { for: "fc-m14", text: "Minutes jouées sur 14 jours" }), m14,
      el("label", { for: "fc-m28", text: "Minutes jouées sur 28 jours" }), m28,
      el("label", { for: "fc-bless", text: "Blessure ou douleur en cours ?" }), blessure,
      el("label", { for: "fc-note", text: "Note pour le staff" }), note,
      bouton
    ]),
    signature()
  );
  bouton.addEventListener("click", async () => {
    const date = champDate.value;
    if (!date || date > dateLocale()) return afficherMessage("Choisis une date valide (pas dans le futur).", "erreur");
    if (m14.value === "" || m28.value === "") return afficherMessage("Remplis les deux durées (0 si aucune minute).", "erreur");
    const v14 = Number(m14.value), v28 = Number(m28.value);
    if (!Number.isInteger(v14) || !Number.isInteger(v28) || v14 < 0 || v28 > 4000 || v14 > v28) return afficherMessage("Vérifie les minutes : le total sur 28 jours inclut celui sur 14 jours.", "erreur");
    if (!blessure.value) return afficherMessage("Indique s'il y a une blessure ou une douleur.", "erreur");
    bouton.disabled = true;
    try {
      const { error } = await sb.from("fiches_club").upsert({ athlete_id: a.id, date, minutes_14j: v14, minutes_28j: v28, blessure: blessure.value === "oui", commentaire: note.value.trim() || null }, { onConflict: "athlete_id,date" });
      if (error) throw error;
      afficherMessage("Fiche enregistrée pour " + a.nom + ".", "succes");
      ecranGroupes(profilStaff);
    } catch (err) { afficherMessage(messageErreur(err), "erreur"); bouton.disabled = false; }
  });
  window.scrollTo(0, 0);
}
