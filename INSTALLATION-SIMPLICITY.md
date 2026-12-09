# PRIMEBOT 3.5.1 — SIMPLICITY (bêta 1)

## Installation
1. Sauvegarder les données persistantes Railway (notamment mvp.json et servers.json).
2. Déployer la version de main, puis redéployer les commandes slash avec npm run deploy.
3. Republier /prime pour afficher le bouton Session du jour.
4. Dans un salon destiné aux joueurs, un administrateur peut exécuter /moi publier:oui pour publier le bouton permanent Ouvrir mon espace. /moi seul reste une ouverture privée.
5. Contrôler les permissions, les commandes et les interactions sur Discord.

## Utilisation
- Staff : /prime > Session du jour. Sélection d'équipe mémorisée par utilisateur et par serveur. Boutons vers disponibilités, composition, convocations, contrôle vocal, MVP, déclarations, bilan, ouverture et clôture.
- Staff : validation/refus des déclarations par menu sans recopier l'identifiant d'un dossier ; consultation des derniers bilans clôturés.
- Administrateur : Session du jour > Réglages. Sélection native du salon vocal, formulaire d'horaires et activation/désactivation du contrôle vocal. Ouverture automatique configurable par jours de semaine et heure Europe/Paris ; désactivée par défaut.
- Joueur : /moi. Accès réservé aux rôles joueurs de l'équipe sélectionnée. Liens vers les messages de disponibilité et composition existants, formulaires de retard/absence, statut des déclarations, pseudo enregistré, statistiques MVP et niveau disciplinaire personnel.
- Système : accès depuis /prime à l'export configuration, au diagnostic, à l'état de santé et au journal staff, sous réserve des permissions des commandes existantes.

## Conservation des données
Les préférences et paramètres SESSION sont stockés dans mvp.json avec les mécanismes de sauvegarde existants. Aucun fichier de configuration de production n'est modifié. Les contrôles d'accès sont réévalués à chaque interaction. Les réglages d'ouverture automatique sont exportés, mais pas les préférences personnelles ni les déclarations.

## Limites de cette bêta
Les votes de disponibilités et les confirmations de convocation continuent à se faire sur les messages officiels via leurs réactions. Le pseudo se modifie toujours via le salon pseudo configuré. Le panneau ne remplace pas encore l'intégralité de /setup ni les assistants spécialisés. Les anciens raccourcis restent disponibles. La clôture, le MVP et les rappels de convocation ne sont pas automatisés par cette mise à jour ; aucune sanction n'est déclenchée par les déclarations.
L'ouverture automatique fonctionne uniquement si le bot est en ligne, entre l'heure d'ouverture et l'heure de fin configurées, sans rouvrir une session existante. Les jours 1 à 7 correspondent à lundi à dimanche.
Les actions rapides SIMPLICITY utilisent des identifiants de composants persistants. Les anciens assistants FLUIDITY et COMPO peuvent toujours expirer et doivent alors être rouverts. Les messages éphémères restent soumis aux limites de Discord.
Les panneaux d'assistance et les accès directs à toutes les statistiques restent à développer.

## Validation
Le test tests/simplicity.js utilise des doubles Discord et un stockage simulé. Ses 76 vérifications ont réussi dans un environnement JS simulé. Il est ajouté à npm test ; la suite Node complète, les builders Discord.js réels et les interactions Railway/Discord doivent être contrôlés avant de considérer la bêta comme stable.
