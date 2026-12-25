/* Groupes de travail (staff) : minutes de match calculées depuis les séances, fiche club et classement automatique.
   Chargé après app.js et equipe.js. Seuils proposés, à valider par le staff médical. */
const SEUILS_GROUPES = { minutesA14j: 270, minutesB28j: 90, fraicheurJours: 15 };
const DEF_GROUPES = [
  ["medical", "Avis médical", "niv-rouge", "Blessure ou douleur signalée : avis médical avant toute charge."],
  ["inconnu", "À renseigner", "niv-jaune", "Aucune séance ni fiche club récente."],
  ["A", "Récupération", "niv-orange", "Très sollicité : peu de volume."],
  ["B", "Remise en jambes", "niv-jaune", "A peu joué : compléments progressifs."],
  ["C", "Programme normal", "", "Programme collectif."]
];

function joursEntre(d1, d2) { return Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000); }

/* Minutes de match sur 14 et 28 jours. Deux saisies le même jour (joueur puis staff) : la plus longue compte. */
function minutesMatch(seances, aujourdhui) {
  const parJour = {};
  let actif = false;
  for (const s of seances) {
    const age = joursEntre(s.date, aujourdhui);
    if (age < 0 || age > 27) continue;
    if (age <= SEUILS_GROUPES.fraicheurJours) actif = true;
    if (s.categorie === "match_competition") parJour[s.date] = Math.max(parJour[s.date] || 0, Number(s.duree_min) || 0);
  }
  const total = (n) => Object.entries(parJour).reduce((t, [d, v]) => t + (joursEntre(d, aujourdhui) < n ? v : 0), 0);
  return { m14: total(14), m28: total(28), actif };
}

/* fiche = dernière fiche club (ou undefined) ; appli = résultat de minutesMatch */
function classerJoueur(fiche, appli, aujourdhui) {
  const S = SEUILS_GROUPES;
  if (fiche && fiche.blessure) return ["medical", "Blessure ou douleur signalée le " + dateFr(fiche.date)];
  const recente = fiche && joursEntre(fiche.date, aujourdhui) <= S.fraicheurJours ? fiche : null;
  if (!recente && !appli.actif) return ["inconnu", "Aucune séance ni fiche club depuis " + S.fraicheurJours + " jours"];
  /* On garde le total le plus élevé des deux sources (jamais additionnées, pour ne pas compter un match deux fois) */
  const m14 = Math.max(appli.m14, recente ? recente.minutes_14j : 0);
  const m28 = Math.max(appli.m28, recente ? recente.minutes_28j : 0);
  const texte = m14 + " min sur 14 j, " + m28 + " min sur 28 j" + (recente ? "" : " · blessure : pas de fiche club récente");
  if (m14 >= S.minutesA14j) return ["A", texte];
  if (m28 < S.minutesB28j) return ["B", texte];
  return ["C", texte];
}

/* Lit toutes les séances des 28 derniers jours, par pages (Supabase limite chaque réponse à 1000 lignes) */
async function seancesRecentes(aujourdhui) {
  const debut = new Date(aujourdhui + "T12:00:00"); debut.setDate(debut.getDate() - 27);
  const tout = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from("seances").select("athlete_id, date, categorie, duree_min").gte("date", dateLocale(debut)).order("id").range(de, de + 999);
    if (error) throw error;
    tout.push(...(data || []));
    if ((data || []).length < 1000) return tout;
  }
}

async function ecranGroupes(profilStaff) {
  racine.replaceChildren();
  const zone = el("div", {}, [el("p", { class: "petit", text: "Chargement…" })]);
  racine.append(
    enTete("Groupes", demarrer),
    el("section", { class: "carte" }, [
      el("p", { class: "petit", text: "Les minutes sont calculées à partir des séances « Match / compétition » saisies dans l'application, complétées par la fiche club (valable " + SEUILS_GROUPES.fraicheurJours + " jours). Seuils proposés, à valider par le staff médical. Touche un joueur pour saisir sa fiche club." })
    ]),
    zone, signature()
  );
  window.scrollTo(0, 0);
  try {
    const aujourdhui = dateLocale();
    const [rp, rf, seances] = await Promise.all([
      sb.from("profiles").select("id, nom, club, poste, consentement_at").eq("role", "athlete").order("nom"),
      sb.from("fiches_club").select("athlete_id, date, minutes_14j, minutes_28j, blessure, commentaire").order("date", { ascending: false }),
      seancesRecentes(aujourdhui)
    ]);
    for (const r of [rp, rf]) if (r.error) throw r.error;
    const groupes = Object.fromEntries(DEF_GROUPES.map(([k]) => [k, []]));
    for (const a of (rp.data || []).filter((x) => x.consentement_at)) {
      const fiche = (rf.data || []).find((f) => f.athlete_id === a.id);
      const appli = minutesMatch(seances.filter((s) => s.athlete_id === a.id), aujourdhui);
      const [k, raison] = classerJoueur(fiche, appli, aujourdhui);
      groupes[k].push({ a, fiche, raison, appli });
    }
    zone.replaceChildren(...DEF_GROUPES.map(([k, titre, niveau, consigne]) => el("section", { class: "carte" }, [
      el("h2", { text: titre + " (" + groupes[k].length + ")" }),
      el("p", { class: "petit", text: consigne }),
      ...groupes[k].map(({ a, fiche, raison, appli }) => el("button", { class: "ligne-athlete " + niveau, type: "button", onclick: () => ecranFicheClub(profilStaff, a, fiche, appli) }, [
        el("div", { class: "ligne-haut" }, [el("strong", { text: a.nom || "Sans nom" }), el("span", { class: "petit", text: [a.poste, a.club].filter(Boolean).join(" · ") })]),
        el("div", { class: "petit", text: raison }),
        fiche && fiche.commentaire ? el("div", { class: "petit", text: "Note : " + fiche.commentaire }) : ""
      ]))
    ])));
  } catch (err) { zone.replaceChildren(el("p", { class: "petit", text: messageErreur(err) })); }
}

function ecranFicheClub(profilStaff, a, ancienne, appli) {
  racine.replaceChildren();
  const champDate = el("input", { type: "date", id: "fc-date", value: dateLocale(), max: dateLocale() });
  const nombre = (id, max) => el("input", { id, type: "number", inputmode: "numeric", min: "0", max: String(max) });
  const m14 = nombre("fc-m14", 2000), m28 = nombre("fc-m28", 4000);
  if (appli && appli.actif) { m14.value = String(appli.m14); m28.value = String(appli.m28); }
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
