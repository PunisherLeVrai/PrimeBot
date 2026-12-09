# PRIMEBOT 3.5.2 — ONE TOUCH (bêta 1)

## Installation
La version conserve les définitions de commandes slash de SIMPLICITY 3.5.1. Si /moi et /session sont déjà déployées, aucun nouveau déploiement des commandes slash n'est nécessaire. Sauvegarder les données persistantes Railway, vérifier le déploiement du bot, puis republier /prime pour afficher le nouvel accueil. Les anciens boutons sont conservés.

## Staff
- /prime > Ma soirée : action recommandée selon l'heure de Paris, les paramètres de l'équipe, la composition du jour, les déclarations, le contrôle vocal enregistré et l'état des scrutins MVP. Il s'agit d'une recommandation calculée à l'ouverture/actualisation, pas d'un état Discord actualisé en continu.
- Toutes les actions : accès aux disponibilités et rappels existants, compositions, convocations, vocal, déclarations, MVP, réglages et bilans. Sessions à terminer : accès aux 25 dernières sessions passées encore ouvertes ; les disponibilités historiques ne sont pas relues depuis les messages hebdomadaires.
- Composition rapide : la dernière formation et le dernier salon sont réutilisés si accessibles. L'éditeur s'ouvre directement ; le onze n'est pas copié automatiquement. Si une composition existe aujourd'hui, l'éditeur de cette composition s'ouvre. Sinon les joueurs sont sélectionnés manuellement. Un instantané des joueurs disponibles est affiché si la lecture aboutit. En cas de premier usage ou d'accès manquant, l'assistant classique prend le relais.
- MVP rapide : propose les candidats de la composition du jour. Publication manuelle. Le lancement rapide refuse une deuxième élection pour la même date/équipe ; les anciens parcours avancés restent disponibles.
- Mon effectif : assistant effectif existant.
- Mon club : réglages SESSION par équipe, paramètres MVP du serveur via sélecteurs natifs des salons et rôles, accès à l'assistant /setup existant. Les rôles de récompense doivent être non privilégiés et modifiables par le bot.
- Administration : export, état de santé, diagnostic et journal staff.

## Joueurs
/moi ouvre un panneau privé réduit. Le bouton permanent publié avec /moi publier:oui reste valable. Les disponibilités et convocations sont toujours enregistrées par les réactions des joueurs sur les messages officiels. Si le salon est accessible et connu, le lien des disponibilités du jour est proposé directement. Le bot ne peut pas ajouter une réaction au nom d'un utilisateur Discord ; aucun second système de votes n'a été introduit. Les déclarations sont regroupées dans un seul menu.

## Archivage automatique
Opt-in, désactivé par défaut. Activer dans Ma soirée > Toutes les actions > Réglages, ou Mon club > Sessions & horaires. À partir de l'heure de fin configurée et avant minuit, le bot peut archiver la session du jour si :
- une session est ouverte, avec une composition du jour ;
- les disponibilités et les réactions sont lisibles, sans erreur ;
- tous les MVP de la date/équipe sont terminés et publiés (au moins un scrutin) ;
- aucune déclaration n'est en attente ;
- un contrôle vocal valide est enregistré si un salon vocal est configuré.

Les conditions sont revérifiées après les lectures réseau ; une tentative de lecture est limitée à une toutes les cinq minutes par équipe et date. Si une condition manque, la session reste ouverte. Après minuit, la clôture reste manuelle. Aucun lancement automatique du MVP, aucune modification automatique de sanction, aucune notification automatique de rôle supplémentaire. Les réglages sont conservés dans le stockage existant et inclus dans l'export configuration.

## Limites / validation
Les tests ONE TOUCH (40 vérifications) et SIMPLICITY adaptés (59 vérifications) ont réussi avec un environnement JavaScript simulé, des doubles Discord et un stockage simulé. La suite Node complète, les builders Discord.js réels et Railway/Discord restent à valider. Les fonctionnalités existantes et les raccourcis slash sont conservés. Une fusion complète de toutes les interfaces de setup, les votes directs par boutons avec migration de tous les contrôles, le lancement automatique du MVP et les rappels automatiques de convocations restent hors de cette bêta.
