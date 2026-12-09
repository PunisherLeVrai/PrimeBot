# PRIMEBOT 3.5 — SESSION (bêta 1)

Branche de développement : feature/session-3.5. Base : main après CONTROL, export complet et rapport COMPO étendu. Ne pas fusionner sans validation Discord et Railway.

## Périmètre de cette bêta

- /prime > Sessions & compositions > Bilan du jour : synthèse privée des disponibilités, convocations, contrôle vocal, déclarations et scrutins MVP. Seule la date actuelle de Paris est utilisée, indépendamment du sélecteur hebdomadaire.
- /session rapport : rapport de la date choisie. Les disponibilités hebdomadaires ne sont jamais interprétées comme des réponses historiques ; une date passée indique qu'elles n'ont pas été relues.
- /session configurer : administrateur, équipe, salon vocal, validation, rendez-vous, fin, contrôle auto. Les compositions utilisent ces horaires lors de la publication ou modification. Valeurs initiales 19h45, 20h45 et 23h00. Les horaires sont en Europe/Paris et la fin doit être le même jour.
- /session ouvrir : staff, ouvre la session du jour pour l'équipe. /session vocal : instantané manuel. Si le contrôle auto est activé, le bot enregistre un instantané entre le rendez-vous et la fin prévue, à la première vérification disponible (boucle d'une minute). Un instantané tardif n'est pas une preuve d'heure d'arrivée. Aucun enregistrement audio, aucun suivi continu, aucune sanction automatique.
- /session declarer : joueur disposant d'un rôle joueur configuré de l'équipe, type, date, précision facultative. Dossier privé accessible au staff avec /session declarations (date/page) et /session decision (identifiant du dossier). Aucune notification automatique, aucune exemption disciplinaire automatique. Éviter les renseignements médicaux ou sensibles dans la précision.
- /session terminer confirmer:oui : clôture et archivage manuel ; refuse une erreur de lecture actuelle ou un scrutin MVP non publié. Les archives sont une photographie à l'heure indiquée. Après minuit, utiliser la date de la session ; les disponibilités de la veille ne sont pas relues. Un MVP lancé après minuit appartient à la nouvelle date et n'est pas rattaché automatiquement à la veille.
- /session compositions : historique des 100 dernières versions de compositions par équipe, avec contrôle d'accès au salon d'origine. Les compositions déjà existantes entrent dans l'historique lors de la prochaine publication/modification.
- /compo : sauvegarde automatique des affectations modifiées, reprise/effacement depuis l'éditeur. Un brouillon par staff et équipe, valable sept jours ; relancer la même formation, le même salon et le même mode (nouvelle composition ou modification). Une publication intermédiaire rend le brouillon précédent incompatible. Les photos et mentions ne sont pas sauvegardées dans le brouillon ; elles doivent être renseignées de nouveau si nécessaire. L'ancien bouton Annuler ferme l'éditeur sans supprimer le brouillon ; utiliser Effacer brouillon pour le retirer.
- /export_config : nouveaux réglages SESSION par équipe, sans données personnelles, archives, brouillons ni votes individuels.

## Données

Le nouveau champ session35 de mvp.json utilise le stockage atomique existant et bénéficie des sauvegardes CONTROL. Ne pas supprimer ce fichier ni modifier PRIME_DATA_DIR/PRIME_MVP_FILE. Les données détaillées et les motifs des déclarations restent confidentiels ; l'exploitant ayant accès au volume peut les lire. Les données de sessions et déclarations n'ont pas encore de politique de purge configurable ; les brouillons expirés sont nettoyés à l'enregistrement suivant et l'historique compo est plafonné à 100 versions par équipe.

## Validation avant fusion

Installer les dépendances dans un environnement de test : npm ci si un fichier de verrouillage est présent, sinon npm install. Exécuter npm run validate et npm test. Les scénarios SESSION ont été exécutés avec un stockage et des objets simulés ; la syntaxe des nouveaux fichiers a été contrôlée, pas leur sérialisation par Discord.js réel. Les tests de la version CONTROL de référence ont passé localement ; la suite complète sur cette branche n'a pas été exécutée dans le conteneur.

Sur un serveur de test, vérifier la commande /session, les droits staff et joueur, l'accès aux salons, l'ouverture de session, les brouillons, les réactions et le rôle Convoqué, le contrôle vocal, les déclarations, l'export et la fin de session. Tester un redémarrage avec volume persistant. Les nouveaux paramètres de salon vocal nécessitent que le bot voie ce salon ; l'intent GuildVoiceStates a été ajouté dans le code. Aucun intent privilégié supplémentaire n'est requis pour les états vocaux.

Une fois la branche validée et fusionnée : sauvegarder la production, redéployer les commandes slash avec npm run deploy, redéployer le bot sur Railway et republier /prime si nécessaire. Le patch ne modifie aucun fichier de configuration existant.

## Reste à développer pour SESSION définitive

Banc indépendant, changement de formation dans l'éditeur, réactions exclusives, rappels de convocation, annulation et verrouillage des compositions publiées, téléversement direct d'une photo, suivi des heures d'arrivée/départ, notification des déclarations et rapport automatique de fin de session. Intégration complète des réglages dans /setup, décision par boutons et exemption disciplinaire restent également à traiter. PERFORMANCE, EVOLUTION et Tactical AI ne font pas partie de cette bêta.
