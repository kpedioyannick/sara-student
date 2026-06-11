// Système i18n custom léger (FR + EN) — pas de library externe.
//
// Usage :
//   import { useTranslation, LangProvider } from '../lib/i18n';
//   const { t, lang, setLang } = useTranslation();
//   <button>{t('topnav.logout')}</button>
//
// Persistance : localStorage['saraLang'].
// Auto-init : si user.userSettings.program === 'us' ET pas de saraLang stocké
//             → init 'en'. Sinon 'fr'.

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getCurrentUser } from './api';

const STORAGE_KEY = 'saraLang';
const SUPPORTED = ['fr', 'en'];

// ─────────────────────────────────────────────────────────────────────────────
// Dictionnaires — clés flat type 'domain.subkey'. Si une clé manque dans EN,
// le fallback est FR (puis la clé elle-même).
// ─────────────────────────────────────────────────────────────────────────────

const dict = {
  fr: {
    // ─── Common ───
    'common.loading': 'Chargement…',
    'common.cancel': 'Annuler',
    'common.confirm': 'Confirmer',
    'common.close': 'Fermer',
    'common.save': 'Enregistrer',
    'common.delete': 'Supprimer',
    'common.edit': 'Modifier',
    'common.back': 'Retour',
    'common.next': 'Suivant',
    'common.previous': 'Précédent',
    'common.continue': 'Continuer',
    'common.open': 'Ouvrir',
    'common.error': 'Erreur',
    'common.create': 'Créer',
    'common.creating': 'Création…',
    'common.saving': 'Enregistrement…',
    'common.errorPrefix': 'Erreur',

    // ─── TopNav ───
    'topnav.notifications': 'Notifications',
    'topnav.planning': 'Mon planning',
    'topnav.history': 'Mon historique',
    'history.tag': 'Historique',
    'history.count': '{n} exercice(s)',
    'history.filter.subject': 'Matière',
    'history.filter.allSubjects': 'Toutes les matières',
    'history.filter.chapter': 'Chapitre',
    'history.filter.allChapters': 'Tous les chapitres',
    'history.empty': 'Aucun exercice pour ce filtre.',
    'history.error': 'Impossible de charger l’historique.',
    'history.untitled': 'Exercice',
    'history.qtype.multichoice': 'QCM',
    'history.qtype.qcm': 'QCM',
    'history.qtype.open_exercise': 'Exercice ouvert',
    'history.qtype.fillblanks': 'Texte à trous',
    'history.qtype.textinputquiz': 'Saisie',
    'history.qtype.ordering': 'Remise en ordre',
    'history.qtype.annale': 'Annale',
    'topnav.account': 'Mon compte',
    'topnav.logout': 'Se déconnecter',
    'topnav.changeClass': 'Changer de classe',
    'topnav.role.student': 'Élève',
    'topnav.info.class': 'Classe',
    'topnav.info.program': 'Programme',
    'topnav.info.lang': 'Langue UI',
    'topnav.program.fr': 'Français',
    'topnav.program.us': 'US',

    // ─── AuthShell ───
    'auth.login.title': 'Bon retour parmi nous',
    'auth.login.subtitle': "Reprends ta progression là où tu t'es arrêté.",
    'auth.login.id': 'Identifiant',
    'auth.login.idPlaceholder': 'ton identifiant ou e-mail',
    'auth.login.password': 'Mot de passe',
    'auth.login.forgotPw': 'Mot de passe oublié ?',
    'auth.login.stayConnected': 'Rester connecté sur cet appareil',
    'auth.login.submit': 'Se connecter',
    'auth.login.submitting': 'Connexion…',
    'auth.login.invalidCreds': 'Identifiants invalides',
    'auth.login.or': 'ou',
    'auth.login.googleBtn': 'Continuer avec Google',
    'auth.login.appleBtn': 'Continuer avec Apple',
    'auth.login.noAccount': 'Pas encore de compte ?',
    'auth.login.createAccount': 'Créer un compte',
    'auth.login.haveAccount': 'Déjà inscrit ?',
    'auth.brand.eyebrow': 'Plateforme de révision',
    'auth.brand.h1.line1': 'Une fiche,',
    'auth.brand.h1.line2': 'un objectif,',
    'auth.brand.h1.line3': 'un déclic.',
    'auth.brand.tagline': "Sara t'accompagne du CP à la Terminale (et au-delà) — fiches générées par objectif et 4 modes d'activité pour mémoriser, comprendre, appliquer, analyser.",
    'auth.brand.metric1.value': '12 cycles',
    'auth.brand.metric1.label': 'CP → Terminale',
    'auth.brand.metric2.value': '4 modes',
    'auth.brand.metric2.label': 'Taxonomie Bloom',
    'auth.brand.metric3.value': '∞',
    'auth.brand.metric3.label': 'Fiches générées',
    'auth.login.eyebrow': 'Connexion',
    'auth.login.pwAria': 'Afficher le mot de passe',
    'auth.login.connectionFailed': 'Connexion impossible',
    'auth.social.comingSoon': 'Bientôt disponible',
    'auth.copyright': '© 2026 Sara',
    'auth.google.oauthFailed': 'Connexion Google échouée ({err}). Clique pour fermer.',

    // ─── Auth — Register ───
    'auth.register.eyebrow': 'Créer un compte · Étape',
    'auth.register.step1.title': 'On commence par toi',
    'auth.register.step1.subtitle': 'Ton identifiant et un mot de passe pour sécuriser ton compte.',
    'auth.register.name': 'Prénom',
    'auth.register.email': 'Adresse e-mail',
    'auth.register.pw': 'Mot de passe',
    'auth.register.pwHint': 'Minimum 6 caractères',
    'auth.register.terms': "En créant un compte, tu acceptes les",
    'auth.register.termsLink': 'Conditions générales',
    'auth.register.privacyLink': 'Politique de confidentialité',
    'auth.register.step2.title': 'Choisis ton programme',
    'auth.register.step2.subtitle': 'On adapte les fiches et le vocabulaire à ton système scolaire.',
    'auth.register.step2.eyebrow': 'Choisis ta classe',
    'auth.register.step3.title': 'Et dans quelle langue ?',
    'auth.register.step3.subtitle': "L'interface de Sara — tu peux changer plus tard depuis tes réglages.",
    'auth.register.submit': 'Créer mon compte',
    'auth.register.namePlaceholder': 'Léa',
    'auth.register.emailPlaceholder': 'prenom@exemple.fr',

    // ─── Auth — Forgot ───
    'auth.forgot.title': 'Mot de passe oublié',
    'auth.forgot.subtitle': 'Tape ton e-mail, on envoie un lien de réinitialisation.',
    'auth.forgot.sent.title': 'Vérifie ta boîte mail',
    'auth.forgot.sent.expiry': 'Le lien expire dans 30 minutes.',
    'auth.forgot.sent.back': 'Retour à la connexion',
    'auth.forgot.sent.resend': 'Renvoyer le lien',
    'auth.forgot.submit': 'Envoyer le lien',
    'auth.forgot.eyebrow': 'Réinitialisation',
    'auth.forgot.titleQ': 'Mot de passe oublié ?',
    'auth.forgot.subtitleAlt': "Indique ton adresse e-mail. On t'envoie un lien pour choisir un nouveau mot de passe.",
    'auth.forgot.sent.body': 'Si {email} existe, un lien de réinitialisation y est arrivé. Le lien expire dans 30 minutes.',

    // ─── Session ───
    'session.expired.title': 'Session expirée',
    'session.expired.message': "Ta connexion a expiré. Tu peux continuer à consulter les cours, mais pour accéder à ton planning ou créer un chapitre, reconnecte-toi.",
    'session.expired.later': 'Plus tard',
    'session.expired.reconnect': 'Se reconnecter',

    // ─── Logout modal ───
    'logout.title': 'Se déconnecter ?',
    'logout.message': 'Ta session sera fermée. Tu pourras te reconnecter avec tes identifiants ou via Google.',

    // ─── CyclePicker ───
    'cycle.eyebrow': "Bonjour, c'est Sara",
    'cycle.subtitle': 'Choisis ta classe pour commencer à réviser.',
    'cycle.classesCount': 'classes',
    'cycle.noContent': 'Aucun contenu pour cette classe pour le moment',
    'cycle.h1.line1': 'Une fiche, un objectif,',
    'cycle.h1.line2': 'un déclic.',

    // ─── SubjectView ───
    'subject.tabs.eyebrow': 'Matière',
    'subject.h1': 'Mes chapitres',
    'subject.objectives': 'objectifs',
    'subject.allChapters': 'Tous les chapitres',
    'subject.objectivesCountShort': '{validated} / {total} objectifs',
    'subject.chapterTag': 'Chapitre',
    'subject.statusGenerating': 'Génération…',
    'subject.statusSeeded': 'Objectifs OK',
    'subject.statusEmpty': 'Vide',
    'subject.preparingObjectives': 'Préparation des objectifs en cours…',
    'subject.newChapter': 'Nouveau chapitre',
    'subject.newChapter.eyebrow': 'Nouveau chapitre',
    'subject.newChapter.h3': 'De quoi parle ce chapitre ?',
    'subject.newChapter.subtitle': "Donne un titre. On l'ajustera et on prépare les objectifs pour toi dans {subject}.",
    'subject.newChapter.placeholder': 'ex. les fractions, la 1re guerre mondiale…',
    'subject.newChapter.errTitleShort': 'Donne un titre un peu plus explicite.',
    'subject.newChapter.errCreate': 'Création impossible',
    'subject.newChapter.create': 'Créer le chapitre',
    'subject.newChapter.continue': 'Continuer',
    'subject.newChapter.searching': 'Recherche…',
    'subject.newChapter.foundTitle': 'Ça existe peut-être déjà',
    'subject.newChapter.foundSubtitle': 'On a trouvé des chapitres proches dans {subject}. Clique pour y aller, ou crée quand même.',
    'subject.newChapter.objectivesLabel': 'Objectifs concernés',
    'subject.newChapter.createAnyway': 'Créer quand même « {title} »',
    'subject.newChapter.back': 'Modifier le titre',
    'subject.thisSubjectFallback': 'cette matière',
    'guest.prompt.title': 'Crée un compte pour continuer',
    'guest.prompt.subtitle': 'Cette action nécessite un compte. Inscris-toi, connecte-toi, ou reviens à ton exercice.',
    'guest.prompt.register': "S'inscrire",
    'guest.prompt.login': 'Se connecter',
    'guest.prompt.back': 'Revenir à mon exercice',

    // ─── ChapterSheet ───
    'chapter.eyebrow': 'Objectifs',
    'chapter.resume': 'Reprendre',
    'chapter.objectivesCount': 'objectif|objectifs',
    'chapter.validated': '{n}/{total} validé{s}',
    'chapter.empty': 'Aucun chapitre pour le moment.',
    'chapter.tag.mathematics': 'Mathématiques',
    'chapter.tag.fallbackClass': '4ème',
    'chapter.progress': 'Progression',
    'chapter.objectivesHeader': 'Objectifs · {total}',
    'chapter.ficheComing': 'Fiche à venir',
    'chapter.inProgress': 'En cours',
    'chapter.resumeAt': "Reprends à l'objectif",
    'chapter.exos': 'exos',
    'chapter.objDone': '✓ validé',

    // ─── FicheView ───
    'fiche.objective': 'Objectif {n} / {total}',
    'fiche.prev': 'Précédent',
    'fiche.next': 'Suivant',
    'fiche.exploreCourse': 'Explore le cours',
    'fiche.launchActivity': 'Lance une activité ciblée',
    'fiche.linked.titleBrevet': 'Objectifs de 3e à réviser',
    'fiche.linked.titleThird': 'Au Brevet, ça correspond à',
    'fiche.annales': "S'entraîner sur les annales du Brevet",
    'fiche.annaleCardTitle': "Fais l'Exercice {n}",
    'annale.cta.title': 'Faire une annale complète',
    'annale.cta.sub': '{count} sujet(s) du Brevet disponible(s)',
    'annale.picker.header': "Choisis un sujet d'examen",
    'annale.picker.exoCount': '{count} exercice(s)',
    'annale.exoCounter': 'Exercice {current} / {total}',
    'fiche.pending.title': 'Génération de ta fiche de révision en cours…',
    'fiche.pending.subtitle': "Sara prépare ta fiche personnalisée. Ça prend quelques secondes — pas besoin de cliquer, la fiche apparaîtra ici dès qu'elle est prête.",
    'fiche.label': 'Fiche de révision',
    'fiche.classFallback': '4ème',
    'fiche.objectivePrev': 'Objectif précédent',
    'fiche.objectiveNext': 'Objectif suivant',
    'fiche.content.depFallback': "Génère d'abord la dépendance",
    'fiche.content.depAria': "Dépend d'une autre activité",

    // ─── BLOOM ───
    'bloom.memoriser.label': 'Mémoriser',
    'bloom.memoriser.sub': 'Définitions, dates, formules',
    'bloom.memoriser.verbAction': 'mémoriser',
    'bloom.comprendre.label': 'Comprendre',
    'bloom.comprendre.sub': 'Explication, reformulation',
    'bloom.comprendre.verbAction': 'comprendre',
    'bloom.appliquer.label': 'Appliquer',
    'bloom.appliquer.sub': 'Exercices guidés',
    'bloom.appliquer.verbAction': 'appliquer',
    'bloom.analyser.label': 'Analyser',
    'bloom.analyser.sub': 'Résolution autonome',
    'bloom.analyser.verbAction': 'analyser',

    // ─── STEP GROUPS (regroupement front 4 Bloom → 3 étapes pédagogiques) ───
    'step.jeComprends.label': 'Je comprends',
    'step.jeComprends.sub': 'Définitions, exemples, mémorisation',
    'step.jeComprends.verbAction': 'comprendre',
    'step.jeMentraine.label': "Je m'entraîne",
    'step.jeMentraine.sub': 'Exercices guidés et autonomes',
    'step.jeMentraine.verbAction': "m'entraîner",
    'step.jeReussis.label': 'Je réussis',
    'step.jeReussis.sub': 'Résolution autonome, synthèse',
    'step.jeReussis.verbAction': 'réussir',
    'step.examen.label': 'Examen',
    'step.examen.sub': "Évaluation type examen, questions variées",
    'step.examen.verbAction': "passer l'examen",

    // ─── ContentButtons (Explore le cours) ───
    'content.annale.label': 'Annale Brevet',
    'content.example.label': 'Exemples corrigés',
    'content.example.sub': 'Cas concrets, pas à pas',
    'content.mindmap.label': 'Carte mentale',
    'content.mindmap.sub': "Vue d'ensemble visuelle",
    'content.videoCourse.label': 'Vidéo cours',
    'content.videoCourse.sub': 'Générée depuis la fiche, voix-off',
    'content.interactiveBook.label': 'Examen interactif',
    'content.interactiveBook.sub': 'Évaluation chapitre',
    'content.comingSoon': 'Bientôt',
    'content.dependsHint': "Génère d'abord la Vidéo cours (≈2 min)",

    // ─── Examen (H5P InteractiveBook, généré à la volée) ───
    'exam.badge': 'Examen',
    'exam.objective.label': 'Examen',
    'exam.objective.sub': 'Évalue cet objectif',
    'exam.chapter.label': 'Examen du chapitre',

    // ─── ActivitySheet ───
    'activity.loading': 'Chargement des exercices…',
    'activity.generating': "Génération de l'exercice…",
    'activity.empty': 'Aucun exercice à {verb} pour cet objectif.',
    'activity.counter': 'Exercice {current} / {total}',
    'activity.question': 'Question {current} / {total}',
    'activity.exerciseAriaTitle': 'Exercice {n}',
    'activity.closeAria': 'Fermer',

    // ─── ContentSheet ───
    'contentsheet.video.pending.title': 'Génération de ta vidéo…',
    'contentsheet.video.pending.subtitle': 'Compte environ 2 minutes pour la 1ʳᵉ vidéo. Tu peux fermer cette fenêtre et revenir.',
    'contentsheet.mindmap.listen': '▶️ Écouter',
    'contentsheet.mindmap.listenTitle': 'Écouter la description',
    'contentsheet.fullscreen.enter': 'Plein écran',
    'contentsheet.fullscreen.exit': 'Quitter le plein écran',
    'contentsheet.notSupported': 'Type {type} non supporté.',
    'contentsheet.noIframe': "Pas d'URL iframe.",
    'contentsheet.iframeTitle': 'Vidéo interactive',

    // ─── Planning ───
    'planning.title': 'Mon planning',
    'planning.weekOf': 'Semaine du',
    'planning.today': "Aujourd'hui",
    'planning.empty': 'Aucun créneau. Clique sur + pour en ajouter un.',
    'planning.slots': 'créneau|créneaux',
    'planning.add': 'Ajouter un créneau',
    'planning.openChapter': 'Ouvrir le chapitre',
    'planning.linkSubject': 'Lier à une matière + un chapitre',
    'planning.subject': 'Matière (workspace)',
    'planning.chapter': 'Chapitre',
    'planning.noSelection': '— Aucun —',
    'planning.loadingChapters': 'chargement…',
    'planning.deleteConfirm': 'Supprimer "{label}" ?',
    'planning.tag': 'Planning',
    'planning.slotsThisWeek': '{n} {label} cette semaine',
    'planning.closeAria': 'Fermer',
    'planning.prevWeek': 'Semaine précédente',
    'planning.nextWeek': 'Semaine suivante',
    'planning.backToThisWeek': 'Revenir à cette semaine',
    'planning.errLoading': 'Erreur de chargement',
    'planning.errPrefix': 'Impossible de charger le planning : {err}',
    'planning.errDelete': 'Suppression impossible : {err}',
    'planning.errSave': 'Enregistrement impossible : {err}',
    'planning.deleteConfirmFallback': 'ce créneau',
    'planning.editSlot': 'Modifier le créneau',
    'planning.newSlot': 'Nouveau créneau',
    'planning.editThisSlot': 'Modifier ce créneau',
    'planning.field.type': 'Type',
    'planning.field.day': 'Jour',
    'planning.field.start': 'Début',
    'planning.field.end': 'Fin',
    'planning.field.recurrence': 'Récurrence',
    'planning.field.title': 'Titre',
    'planning.field.subject': 'Matière (libellé court)',
    'planning.field.room': 'Salle',
    'planning.field.teacher': 'Professeur',
    'planning.type.school': 'Cours',
    'planning.type.revision': 'Révision',
    'planning.recurrence.weekly': 'Hebdo',
    'planning.recurrence.daily': 'Quotidien',
    'planning.recurrence.once': 'Une fois',
    'planning.placeholder.title': 'ex. Mathématiques',
    'planning.placeholder.subject': 'ex. Maths',
    'planning.placeholder.room': 'ex. B204',
    'planning.placeholder.teacher': 'ex. Mme Dupont',
    'planning.chapterLoading': 'chargement…',
    'planning.chapterFieldLabel': 'Chapitre{loading}',
    'planning.chapterLoadingSuffix': ' (chargement…)',
    'planning.noneSubject': '— Aucune —',
    'planning.noneChapter': '— Aucun chapitre —',
    'planning.errTitleOrSubject': 'Renseigne un titre ou une matière.',
    'planning.errEndAfterStart': "L'heure de fin doit être après l'heure de début.",
    'planning.untitled': '(sans titre)',
    'planning.openChapterTitle': 'Ouvrir le chapitre {label}',
    'planning.field.date': 'Date',
    'planning.field.titleOptional': 'Titre (optionnel)',
    'planning.field.description': 'Description',
    'planning.placeholder.description': 'ex. Revoir les formules, finir les exercices 3 et 4…',
    'planning.subjectForClass': 'Matière ({class})',
    'planning.errDateRequired': 'Choisis une date pour ce créneau ponctuel.',
    'planning.errCollision': "Cette plage chevauche un autre créneau. Continuer quand même ?",
    'planning.errTransition': "Action impossible : {err}",

    // Status (dérivé)
    'planning.status.open': 'À faire',
    'planning.status.pending': 'En cours',
    'planning.status.late': 'En retard',
    'planning.status.done': 'Terminée',
    'planning.status.fail': 'Ratée',

    // Subtype (cours / révision / devoir)
    'planning.subtype.school': 'Cours',
    'planning.subtype.revision': 'Révision',
    'planning.subtype.homework': 'Devoir',

    // Actions de transition
    'planning.action.start': 'Commencer',
    'planning.action.complete': 'Terminer',
    'planning.action.reopen': 'Reprendre',

    // Availability (plages dispos)
    'planning.availability.configure': 'Configurer mes plages dispo',
    'planning.availability.title': 'Mes plages de travail',
    'planning.availability.subtitle': 'Quand peux-tu réviser ? Les tâches auto seront placées dans ces plages.',
    'planning.availability.bar': '🕒 Tu peux travailler : {ranges}',
    'planning.availability.errSave': 'Sauvegarde impossible : {err}',

    // Planifier un temps de travail (chaîne SRS)
    'planning.plan.button': 'Planifier un temps de travail',
    'planning.plan.short': 'Planifier',
    'planning.plan.title': 'Planifier un temps de travail',
    'planning.plan.subtitle': 'Choisis un chapitre. On crée 5 séances espacées (J+0, J+1, J+3, J+7, J+21) pour ancrer en mémoire.',
    'planning.plan.firstDate': 'Première séance (optionnel — sinon dès que possible)',
    'planning.plan.previewTitle': 'Séances proposées',
    'planning.plan.noSlotForStep': 'aucun créneau libre',
    'planning.plan.create': 'Créer le plan',
    'planning.plan.errSelect': 'Choisis une matière et un chapitre.',
    'planning.plan.errExists': 'Ce chapitre a déjà un plan dans ton planning.',
    'planning.plan.errNoSlot': 'Pas assez de créneaux libres dans tes disponibilités.',

    // ─── Notifications (À faire, dérivé du planning) ───
    'topnav.notifications.tooltip': 'Tu as {n} tâche(s) dans les 3 prochains jours',
    'notifications.title': 'À faire',
    'notifications.count': '{n} tâche(s) à venir',
    'notifications.empty': 'Rien à faire dans les 3 prochains jours. Ajoute un chapitre à ton planning depuis ta fiche de révision (cœur ❤️).',
    'notifications.group.today': "Aujourd'hui",
    'notifications.group.tomorrow': 'Demain',
    'notifications.group.dayAfter': 'Après-demain',
    'notifications.group.in3days': 'Dans 3 jours',
    'notifications.start': 'Commencer',
    'notifications.openChapter': 'Ouvrir',
    'notifications.eventsTitle': 'Événements',
    'notifications.markAllRead': 'Tout marquer lu',

    // ─── Favoris (cœur sur fiche de révision) ───
    'fiche.favorite.add': 'Ajouter ce chapitre à mon planning (5 séances)',
    'fiche.favorite.alreadyPlanned': '✓ Ce chapitre est déjà dans ton planning.',
    'fiche.favorite.chainCreated': '📚 Plan créé : {count} séances ({intervals}).',
    'fiche.favorite.noSlot': "Pas de créneau libre dans tes disponibilités. Configure-les depuis le planning.",
    'fiche.favorite.errAdd': 'Ajout impossible : {err}',

    // ─── Coach (persona Sara) ───
    'coach.label': 'Sara',
    'coach.fiche.todo': "Teste-toi : lance une activité pour ancrer cet objectif 💡",
    'coach.fiche.inProgress': 'Tu avances bien ici, continue 💪',
    'coach.fiche.struggling': "Cet objectif résiste — refais Mémoriser pour les bases.",
    'coach.fiche.earlyStruggle': "Ça coince un peu — la carte mentale t'aidera à voir l'ensemble.",
    'coach.fiche.validated': 'Objectif maîtrisé ✅ direction le suivant !',
    'coach.exo.correct': 'Bien joué, {correct}/{total} ! 🎉',
    'coach.exo.incorrect': "Pas grave, on apprend en se trompant 🤗",
    'coach.exo.streak': '{n} bonnes réponses d’affilée 🔥',
    'coach.streak.milestone': '{days} jours d’affilée 🔥 incroyable !',
    'coach.celebrate.objective': 'Objectif maîtrisé ✅ Bravo !',
    'coach.celebrate.chapter': 'Chapitre bouclé ! Bravo 🏆',
    'coach.home.today': "{n} révision(s) prévue(s) aujourd'hui.",
    'coach.home.todayNone': "Rien de prévu aujourd'hui — et si tu prenais 10 min ?",
    'coach.home.late': '{n} révision(s) en retard — rattrape-les ?',
    'coach.home.fail': '{n} séance(s) manquée(s) — on les replanifie ?',
    'coach.home.almostDone': 'Plus que {n} objectif(s) pour finir « {chapter} » !',
    'coach.home.streakRisk': 'Tu as {days} jours d’affilée 🔥 ne casse pas ta série — un exo avant ce soir ?',
    'coach.home.abandoned': 'Tu as {n} exo(s) laissé(s) en chemin — reprends quand tu veux.',
    'coach.cta.continue': 'Continuer',
    'coach.cta.memorize': 'Mémoriser',
    'coach.cta.mindmap': 'Carte mentale',
    'coach.cta.next': 'Objectif suivant',
    'coach.cta.openPlanning': 'Mon planning',

    // ─── Footer légal ───
    'legal.mentions': 'Mentions légales',
    'legal.cgu': 'CGU',
    'legal.privacy': 'Confidentialité',
    'legal.cookies': 'Cookies',
    'legal.children': 'Protection mineurs',
    'legal.contact': 'Contact',
    'legal.copyright': '© 2026 Sara — Yannick KPEDIO · SIRET 80291283200028',
  },

  en: {
    // ─── Common ───
    'common.loading': 'Loading…',
    'common.cancel': 'Cancel',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'common.save': 'Save',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.back': 'Back',
    'common.next': 'Next',
    'common.previous': 'Previous',
    'common.continue': 'Continue',
    'common.open': 'Open',
    'common.error': 'Error',
    'common.create': 'Create',
    'common.creating': 'Creating…',
    'common.saving': 'Saving…',
    'common.errorPrefix': 'Error',

    // ─── TopNav ───
    'topnav.notifications': 'Notifications',
    'topnav.planning': 'My schedule',
    'topnav.history': 'My history',
    'history.tag': 'History',
    'history.count': '{n} exercise(s)',
    'history.filter.subject': 'Subject',
    'history.filter.allSubjects': 'All subjects',
    'history.filter.chapter': 'Chapter',
    'history.filter.allChapters': 'All chapters',
    'history.empty': 'No exercise for this filter.',
    'history.error': 'Could not load history.',
    'history.untitled': 'Exercise',
    'history.qtype.multichoice': 'MCQ',
    'history.qtype.qcm': 'MCQ',
    'history.qtype.open_exercise': 'Open exercise',
    'history.qtype.fillblanks': 'Fill in the blanks',
    'history.qtype.textinputquiz': 'Text input',
    'history.qtype.ordering': 'Ordering',
    'history.qtype.annale': 'Past paper',
    'topnav.account': 'My account',
    'topnav.logout': 'Sign out',
    'topnav.changeClass': 'Change class',
    'topnav.role.student': 'Student',
    'topnav.info.class': 'Class',
    'topnav.info.program': 'Program',
    'topnav.info.lang': 'UI language',
    'topnav.program.fr': 'French',
    'topnav.program.us': 'US',

    // ─── AuthShell ───
    'auth.login.title': 'Welcome back',
    'auth.login.subtitle': 'Pick up where you left off.',
    'auth.login.id': 'Username',
    'auth.login.idPlaceholder': 'your username or email',
    'auth.login.password': 'Password',
    'auth.login.forgotPw': 'Forgot password?',
    'auth.login.stayConnected': 'Stay signed in on this device',
    'auth.login.submit': 'Sign in',
    'auth.login.submitting': 'Signing in…',
    'auth.login.invalidCreds': 'Invalid credentials',
    'auth.login.or': 'or',
    'auth.login.googleBtn': 'Continue with Google',
    'auth.login.appleBtn': 'Continue with Apple',
    'auth.login.noAccount': "Don't have an account?",
    'auth.login.createAccount': 'Create one',
    'auth.login.haveAccount': 'Already signed up?',
    'auth.brand.eyebrow': 'Revision platform',
    'auth.brand.h1.line1': 'One sheet,',
    'auth.brand.h1.line2': 'one goal,',
    'auth.brand.h1.line3': 'one click.',
    'auth.brand.tagline': 'Sara guides you from K through 12 (and beyond) — sheets generated per objective and 4 activity modes to memorize, understand, apply, analyze.',
    'auth.brand.metric1.value': '12 cycles',
    'auth.brand.metric1.label': 'Grade K → 12',
    'auth.brand.metric2.value': '4 modes',
    'auth.brand.metric2.label': "Bloom's taxonomy",
    'auth.brand.metric3.value': '∞',
    'auth.brand.metric3.label': 'Sheets generated',
    'auth.login.eyebrow': 'Sign in',
    'auth.login.pwAria': 'Show password',
    'auth.login.connectionFailed': 'Sign in failed',
    'auth.social.comingSoon': 'Coming soon',
    'auth.copyright': '© 2026 Sara',
    'auth.google.oauthFailed': 'Google sign-in failed ({err}). Click to dismiss.',

    // ─── Auth — Register ───
    'auth.register.eyebrow': 'Create account · Step',
    'auth.register.step1.title': "Let's start with you",
    'auth.register.step1.subtitle': 'Your username and a password to secure your account.',
    'auth.register.name': 'First name',
    'auth.register.email': 'Email address',
    'auth.register.pw': 'Password',
    'auth.register.pwHint': 'At least 6 characters',
    'auth.register.terms': 'By creating an account, you agree to the',
    'auth.register.termsLink': 'Terms of Service',
    'auth.register.privacyLink': 'Privacy Policy',
    'auth.register.step2.title': 'Choose your program',
    'auth.register.step2.subtitle': 'We adapt sheets and vocabulary to your school system.',
    'auth.register.step2.eyebrow': 'Choose your class',
    'auth.register.step3.title': 'And in which language?',
    'auth.register.step3.subtitle': "Sara's interface — you can change it later in settings.",
    'auth.register.submit': 'Create my account',
    'auth.register.namePlaceholder': 'Lea',
    'auth.register.emailPlaceholder': 'name@example.com',

    // ─── Auth — Forgot ───
    'auth.forgot.title': 'Forgot password',
    'auth.forgot.subtitle': "Enter your email, we'll send a reset link.",
    'auth.forgot.sent.title': 'Check your inbox',
    'auth.forgot.sent.expiry': 'The link expires in 30 minutes.',
    'auth.forgot.sent.back': 'Back to sign in',
    'auth.forgot.sent.resend': 'Resend link',
    'auth.forgot.submit': 'Send link',
    'auth.forgot.eyebrow': 'Reset',
    'auth.forgot.titleQ': 'Forgot password?',
    'auth.forgot.subtitleAlt': "Enter your email. We'll send a link to choose a new password.",
    'auth.forgot.sent.body': 'If {email} exists, a reset link has been sent. The link expires in 30 minutes.',

    // ─── Session ───
    'session.expired.title': 'Session expired',
    'session.expired.message': 'Your session expired. You can keep browsing courses, but to access your schedule or create a chapter, please sign in again.',
    'session.expired.later': 'Later',
    'session.expired.reconnect': 'Sign in again',

    // ─── Logout modal ───
    'logout.title': 'Sign out?',
    'logout.message': 'Your session will end. You can sign in again with your credentials or via Google.',

    // ─── CyclePicker ───
    'cycle.eyebrow': "Hi, I'm Sara",
    'cycle.subtitle': 'Choose your class to start revising.',
    'cycle.classesCount': 'classes',
    'cycle.noContent': 'No content for this class yet',
    'cycle.h1.line1': 'One sheet, one goal,',
    'cycle.h1.line2': 'one click.',

    // ─── SubjectView ───
    'subject.tabs.eyebrow': 'Subject',
    'subject.h1': 'My chapters',
    'subject.objectives': 'objectives',
    'subject.allChapters': 'All chapters',
    'subject.objectivesCountShort': '{validated} / {total} objectives',
    'subject.chapterTag': 'Chapter',
    'subject.statusGenerating': 'Generating…',
    'subject.statusSeeded': 'Objectives ready',
    'subject.statusEmpty': 'Empty',
    'subject.preparingObjectives': 'Preparing objectives…',
    'subject.newChapter': 'New chapter',
    'subject.newChapter.eyebrow': 'New chapter',
    'subject.newChapter.h3': 'What is this chapter about?',
    'subject.newChapter.subtitle': "Give it a title. We'll polish it and prepare objectives for you in {subject}.",
    'subject.newChapter.placeholder': 'e.g. fractions, World War I…',
    'subject.newChapter.errTitleShort': 'Give a slightly clearer title.',
    'subject.newChapter.errCreate': 'Creation failed',
    'subject.newChapter.create': 'Create chapter',
    'subject.newChapter.continue': 'Continue',
    'subject.newChapter.searching': 'Searching…',
    'subject.newChapter.foundTitle': 'This may already exist',
    'subject.newChapter.foundSubtitle': 'We found similar chapters in {subject}. Tap to go there, or create anyway.',
    'subject.newChapter.objectivesLabel': 'Matching objectives',
    'subject.newChapter.createAnyway': 'Create “{title}” anyway',
    'subject.newChapter.back': 'Edit title',
    'subject.thisSubjectFallback': 'this subject',
    'guest.prompt.title': 'Create an account to continue',
    'guest.prompt.subtitle': 'This action needs an account. Sign up, log in, or go back to your exercise.',
    'guest.prompt.register': 'Sign up',
    'guest.prompt.login': 'Log in',
    'guest.prompt.back': 'Back to my exercise',

    // ─── ChapterSheet ───
    'chapter.eyebrow': 'Objectives',
    'chapter.resume': 'Resume',
    'chapter.objectivesCount': 'objective|objectives',
    'chapter.validated': '{n}/{total} done',
    'chapter.empty': 'No chapter yet.',
    'chapter.tag.mathematics': 'Mathematics',
    'chapter.tag.fallbackClass': 'Grade 8',
    'chapter.progress': 'Progress',
    'chapter.objectivesHeader': 'Objectives · {total}',
    'chapter.ficheComing': 'Sheet coming',
    'chapter.inProgress': 'In progress',
    'chapter.resumeAt': 'Resume at objective',
    'chapter.exos': 'exos',
    'chapter.objDone': '✓ done',

    // ─── FicheView ───
    'fiche.objective': 'Objective {n} / {total}',
    'fiche.prev': 'Previous',
    'fiche.next': 'Next',
    'fiche.exploreCourse': 'Explore the course',
    'fiche.launchActivity': 'Launch a focused activity',
    'fiche.linked.titleBrevet': 'Year-9 objectives to review',
    'fiche.linked.titleThird': 'On the exam, this maps to',
    'fiche.annales': 'Practise with Brevet past papers',
    'fiche.annaleCardTitle': 'Do Exercise {n}',
    'annale.cta.title': 'Take a full past paper',
    'annale.cta.sub': '{count} Brevet paper(s) available',
    'annale.picker.header': 'Choose an exam paper',
    'annale.picker.exoCount': '{count} exercise(s)',
    'annale.exoCounter': 'Exercise {current} / {total}',
    'fiche.pending.title': 'Generating your revision sheet…',
    'fiche.pending.subtitle': 'Sara is preparing your custom sheet. A few seconds — no need to click, the sheet will appear here when ready.',
    'fiche.label': 'Revision sheet',
    'fiche.classFallback': 'Grade 8',
    'fiche.objectivePrev': 'Previous objective',
    'fiche.objectiveNext': 'Next objective',
    'fiche.content.depFallback': 'Generate the dependency first',
    'fiche.content.depAria': 'Depends on another activity',

    // ─── BLOOM ───
    'bloom.memoriser.label': 'Memorize',
    'bloom.memoriser.sub': 'Definitions, dates, formulas',
    'bloom.memoriser.verbAction': 'memorize',
    'bloom.comprendre.label': 'Understand',
    'bloom.comprendre.sub': 'Explanation, reformulation',
    'bloom.comprendre.verbAction': 'understand',
    'bloom.appliquer.label': 'Apply',
    'bloom.appliquer.sub': 'Guided exercises',
    'bloom.appliquer.verbAction': 'apply',
    'bloom.analyser.label': 'Analyze',
    'bloom.analyser.sub': 'Independent problem-solving',
    'bloom.analyser.verbAction': 'analyze',

    // ─── STEP GROUPS (front-only regrouping 4 Bloom → 3 pedagogical steps) ───
    'step.jeComprends.label': 'I understand',
    'step.jeComprends.sub': 'Definitions, examples, recall',
    'step.jeComprends.verbAction': 'understand',
    'step.jeMentraine.label': 'I practice',
    'step.jeMentraine.sub': 'Guided and open practice',
    'step.jeMentraine.verbAction': 'practice',
    'step.jeReussis.label': 'I succeed',
    'step.jeReussis.sub': 'Autonomous problem-solving, synthesis',
    'step.jeReussis.verbAction': 'succeed',
    'step.examen.label': 'Exam',
    'step.examen.sub': 'Exam-style assessment, varied questions',
    'step.examen.verbAction': 'take the exam',

    // ─── ContentButtons ───
    'content.annale.label': 'Brevet past paper',
    'content.example.label': 'Worked examples',
    'content.example.sub': 'Concrete cases, step by step',
    'content.mindmap.label': 'Mind map',
    'content.mindmap.sub': 'Visual overview',
    'content.videoCourse.label': 'Course video',
    'content.videoCourse.sub': 'Generated from the sheet, narrated',
    'content.interactiveBook.label': 'Interactive exam',
    'content.interactiveBook.sub': 'Chapter assessment',
    'content.comingSoon': 'Soon',
    'content.dependsHint': 'Generate the Course video first (≈2 min)',

    // ─── Exam (H5P InteractiveBook, generated on the fly) ───
    'exam.badge': 'Exam',
    'exam.objective.label': 'Exam',
    'exam.objective.sub': 'Assess this objective',
    'exam.chapter.label': 'Chapter exam',

    // ─── ActivitySheet ───
    'activity.loading': 'Loading exercises…',
    'activity.generating': 'Generating the exercise…',
    'activity.empty': 'No exercise to {verb} for this objective.',
    'activity.counter': 'Exercise {current} / {total}',
    'activity.question': 'Question {current} / {total}',
    'activity.exerciseAriaTitle': 'Exercise {n}',
    'activity.closeAria': 'Close',

    // ─── ContentSheet ───
    'contentsheet.video.pending.title': 'Generating your video…',
    'contentsheet.video.pending.subtitle': 'Allow about 2 minutes for the first video. You can close this window and come back.',
    'contentsheet.mindmap.listen': '▶️ Listen',
    'contentsheet.mindmap.listenTitle': 'Listen to description',
    'contentsheet.fullscreen.enter': 'Fullscreen',
    'contentsheet.fullscreen.exit': 'Exit fullscreen',
    'contentsheet.notSupported': 'Type {type} not supported.',
    'contentsheet.noIframe': 'No iframe URL.',
    'contentsheet.iframeTitle': 'Interactive video',

    // ─── Planning ───
    'planning.title': 'My schedule',
    'planning.weekOf': 'Week of',
    'planning.today': 'Today',
    'planning.empty': 'No slot. Click + to add one.',
    'planning.slots': 'slot|slots',
    'planning.add': 'Add a slot',
    'planning.openChapter': 'Open chapter',
    'planning.linkSubject': 'Link to subject + chapter',
    'planning.subject': 'Subject (workspace)',
    'planning.chapter': 'Chapter',
    'planning.noSelection': '— None —',
    'planning.loadingChapters': 'loading…',
    'planning.deleteConfirm': 'Delete "{label}"?',
    'planning.tag': 'Schedule',
    'planning.slotsThisWeek': '{n} {label} this week',
    'planning.closeAria': 'Close',
    'planning.prevWeek': 'Previous week',
    'planning.nextWeek': 'Next week',
    'planning.backToThisWeek': 'Back to this week',
    'planning.errLoading': 'Loading error',
    'planning.errPrefix': 'Could not load schedule: {err}',
    'planning.errDelete': 'Delete failed: {err}',
    'planning.errSave': 'Save failed: {err}',
    'planning.deleteConfirmFallback': 'this slot',
    'planning.editSlot': 'Edit slot',
    'planning.newSlot': 'New slot',
    'planning.editThisSlot': 'Edit this slot',
    'planning.field.type': 'Type',
    'planning.field.day': 'Day',
    'planning.field.start': 'Start',
    'planning.field.end': 'End',
    'planning.field.recurrence': 'Recurrence',
    'planning.field.title': 'Title',
    'planning.field.subject': 'Subject (short label)',
    'planning.field.room': 'Room',
    'planning.field.teacher': 'Teacher',
    'planning.type.school': 'Class',
    'planning.type.revision': 'Revision',
    'planning.recurrence.weekly': 'Weekly',
    'planning.recurrence.daily': 'Daily',
    'planning.recurrence.once': 'One-off',
    'planning.placeholder.title': 'e.g. Mathematics',
    'planning.placeholder.subject': 'e.g. Math',
    'planning.placeholder.room': 'e.g. B204',
    'planning.placeholder.teacher': 'e.g. Mrs Smith',
    'planning.chapterLoading': 'loading…',
    'planning.chapterFieldLabel': 'Chapter{loading}',
    'planning.chapterLoadingSuffix': ' (loading…)',
    'planning.noneSubject': '— None —',
    'planning.noneChapter': '— No chapter —',
    'planning.errTitleOrSubject': 'Enter a title or a subject.',
    'planning.errEndAfterStart': 'End time must be after start time.',
    'planning.untitled': '(untitled)',
    'planning.openChapterTitle': 'Open chapter {label}',
    'planning.field.date': 'Date',
    'planning.field.titleOptional': 'Title (optional)',
    'planning.field.description': 'Description',
    'planning.placeholder.description': 'e.g. Review formulas, finish exercises 3 and 4…',
    'planning.subjectForClass': 'Subject ({class})',
    'planning.errDateRequired': 'Pick a date for this one-off slot.',
    'planning.errCollision': 'This slot overlaps with another one. Continue anyway?',
    'planning.errTransition': 'Action failed: {err}',

    // Status (derived)
    'planning.status.open': 'To do',
    'planning.status.pending': 'In progress',
    'planning.status.late': 'Late',
    'planning.status.done': 'Done',
    'planning.status.fail': 'Missed',

    // Subtype
    'planning.subtype.school': 'Class',
    'planning.subtype.revision': 'Revision',
    'planning.subtype.homework': 'Homework',

    // Transition actions
    'planning.action.start': 'Start',
    'planning.action.complete': 'Complete',
    'planning.action.reopen': 'Resume',

    // Availability
    'planning.availability.configure': 'Configure availability',
    'planning.availability.title': 'My work hours',
    'planning.availability.subtitle': 'When can you study? Auto-scheduled tasks will be placed in these windows.',
    'planning.availability.bar': '🕒 You can work: {ranges}',
    'planning.availability.errSave': 'Save failed: {err}',

    // Plan a work session (SRS chain)
    'planning.plan.button': 'Plan a study session',
    'planning.plan.short': 'Plan',
    'planning.plan.title': 'Plan a study session',
    'planning.plan.subtitle': 'Pick a chapter. We create 5 spaced sessions (D+0, D+1, D+3, D+7, D+21) to anchor it in memory.',
    'planning.plan.firstDate': 'First session (optional — otherwise ASAP)',
    'planning.plan.previewTitle': 'Proposed sessions',
    'planning.plan.noSlotForStep': 'no free slot',
    'planning.plan.create': 'Create plan',
    'planning.plan.errSelect': 'Pick a subject and a chapter.',
    'planning.plan.errExists': 'This chapter already has a plan in your schedule.',
    'planning.plan.errNoSlot': 'Not enough free slots in your availability.',

    // ─── Notifications (To-do, derived from schedule) ───
    'topnav.notifications.tooltip': 'You have {n} task(s) in the next 3 days',
    'notifications.title': 'To do',
    'notifications.count': '{n} upcoming task(s)',
    'notifications.empty': 'Nothing to do in the next 3 days. Add a chapter to your schedule from your revision sheet (heart ❤️).',
    'notifications.group.today': 'Today',
    'notifications.group.tomorrow': 'Tomorrow',
    'notifications.group.dayAfter': 'In 2 days',
    'notifications.group.in3days': 'In 3 days',
    'notifications.start': 'Start',
    'notifications.openChapter': 'Open',
    'notifications.eventsTitle': 'Events',
    'notifications.markAllRead': 'Mark all read',

    // ─── Favorite (heart on revision sheet) ───
    'fiche.favorite.add': 'Add this chapter to my schedule (5 sessions)',
    'fiche.favorite.alreadyPlanned': '✓ This chapter is already in your schedule.',
    'fiche.favorite.chainCreated': '📚 Plan created: {count} sessions ({intervals}).',
    'fiche.favorite.noSlot': 'No free slot in your availability. Configure them from the schedule.',
    'fiche.favorite.errAdd': 'Add failed: {err}',

    // ─── Coach (Sara persona) ───
    'coach.label': 'Sara',
    'coach.fiche.todo': 'Test yourself: launch an activity to lock in this objective 💡',
    'coach.fiche.inProgress': "You're making good progress, keep going 💪",
    'coach.fiche.struggling': "This one's tricky — redo Memorize to nail the basics.",
    'coach.fiche.earlyStruggle': "Bit of a struggle — the mind map helps you see the big picture.",
    'coach.fiche.validated': 'Objective mastered ✅ on to the next one!',
    'coach.exo.correct': 'Nice, {correct}/{total}! 🎉',
    'coach.exo.incorrect': 'No worries, mistakes help you learn 🤗',
    'coach.exo.streak': '{n} correct in a row 🔥',
    'coach.streak.milestone': '{days}-day streak 🔥 amazing!',
    'coach.celebrate.objective': 'Objective mastered ✅ Well done!',
    'coach.celebrate.chapter': 'Chapter complete! Great job 🏆',
    'coach.home.today': '{n} review(s) planned for today.',
    'coach.home.todayNone': 'Nothing planned today — how about 10 minutes?',
    'coach.home.late': '{n} review(s) overdue — catch up?',
    'coach.home.fail': '{n} missed session(s) — reschedule them?',
    'coach.home.almostDone': 'Just {n} objective(s) left to finish "{chapter}"!',
    'coach.home.streakRisk': "{days}-day streak 🔥 don't break it — one exercise before tonight?",
    'coach.home.abandoned': 'You left {n} exercise(s) unfinished — pick up anytime.',
    'coach.cta.continue': 'Continue',
    'coach.cta.memorize': 'Memorize',
    'coach.cta.mindmap': 'Mind map',
    'coach.cta.next': 'Next objective',
    'coach.cta.openPlanning': 'My schedule',

    // ─── Footer légal ───
    'legal.mentions': 'Legal mentions',
    'legal.cgu': 'Terms',
    'legal.privacy': 'Privacy',
    'legal.cookies': 'Cookies',
    'legal.children': 'Children safety',
    'legal.contact': 'Contact',
    'legal.copyright': '© 2026 Sara — Yannick KPEDIO · SIRET 80291283200028',
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Context + Provider + Hook
// ─────────────────────────────────────────────────────────────────────────────

const LangContext = createContext(null);

function detectInitialLang() {
  // 1. localStorage (priorité user explicite)
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && SUPPORTED.includes(stored)) return stored;
  } catch {}
  // 2. userSettings.program (auto-detect : program=us → en)
  try {
    const u = getCurrentUser();
    const settings = JSON.parse(u?.userSettings || '{}');
    if (settings.program === 'us') return 'en';
    if (settings.lang && SUPPORTED.includes(settings.lang)) return settings.lang;
  } catch {}
  // 3. Default
  return 'fr';
}

/**
 * Format `t('key', { var: 'value' })` :
 *   "Salut {var}" → "Salut value"
 * Pluralisation simple `singular|plural` séparée par `|` (1 = singular, ≠1 = plural).
 *   t('items', { count: 3 }) sur 'item|items' → 'items'
 */
function format(template, vars) {
  if (!vars) return template;
  let s = template;
  for (const [k, v] of Object.entries(vars)) {
    s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(detectInitialLang);

  // Persiste à chaque changement
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    // Met à jour <html lang="..."> pour accessibilité + CSS :lang() rules
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const value = useMemo(() => {
    const setLang = (l) => {
      if (SUPPORTED.includes(l)) setLangState(l);
    };
    const t = (key, vars) => {
      const table = dict[lang] || dict.fr;
      const tpl = table[key] ?? dict.fr[key] ?? key;
      return format(tpl, vars);
    };
    return { lang, setLang, t, supported: SUPPORTED };
  }, [lang]);

  return React.createElement(LangContext.Provider, { value }, children);
}

export function useTranslation() {
  const ctx = useContext(LangContext);
  if (!ctx) {
    // Fallback safe : renvoie une version dégradée si pas dans le provider
    // (évite les crashs pendant le dev / SSR).
    return {
      lang: 'fr',
      setLang: () => {},
      t: (key) => (dict.fr[key] ?? key),
      supported: SUPPORTED,
    };
  }
  return ctx;
}

// Helper pour les locales Intl (DateTimeFormat, NumberFormat, etc.)
export function intlLocale(lang) {
  return lang === 'en' ? 'en-US' : 'fr-FR';
}
