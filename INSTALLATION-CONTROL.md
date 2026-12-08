# PRIMEBOT 3.4.0 — CONTROL

Base actualisée : `PrimeBot-main(20261207-081701).zip` ; patch CONTROL fourni `PrimeBot-3.4-CONTROL-PATCH(1).zip`. Patch de fichiers complets, sans configuration ni historique inclus. Ce lot traite CONTROL, pas les modules SESSION, PERFORMANCE, EVOLUTION ou Tactical AI. Les commandes et fonctionnalités COMPO/MVP/FLUIDITY existantes restent en place.

## Installation

1. Arrêter le bot ou éviter toute action pendant la sauvegarde et conserver une copie du projet **et des données de production Railway**. Ne pas remplacer `src/config/servers.json` par une copie Git ancienne.
2. Copier les fichiers du patch à la racine du dépôt en conservant l'arborescence. Ne pas supprimer les autres fichiers.
3. Conserver les variables TOKEN et les autres variables existantes. Ne pas modifier le chemin de stockage tant que la migration ci-dessous n'est pas préparée.
4. Redéployer les commandes slash avec `npm run deploy` dans un environnement contenant les variables Discord habituelles, puis redémarrer Railway. Nouvelle commande : `/control`. Une nouvelle publication de `/prime` affiche le bouton Journal staff.
5. Tester avec un compte staff et un compte joueur : `/export_config`, `/control`, `/setup`, un rapport depuis `/prime`, une composition, un MVP. Tester le nettoyage uniquement en mode scan si nécessaire.

## Permissions modifiées

- `/export_config` reste accessible au staff autorisé, en privé. Le JSON et le rapport texte détaillé concernent exclusivement le serveur courant. Aucun chemin interne n’est affiché. Voir la section Export détaillé ci-dessous.
- `/setup`, `/setup_dispo` et `/automations_plus` requièrent désormais Administrateur. La configuration MVP exigeait déjà cette permission. Le staff non administrateur garde les opérations habituelles. Il ne faut pas attribuer Administrateur à tous les membres pour contourner cette restriction.
- `/cleanup_servers` est global : administrateur Discord **et** identifiant autorisé par `PRIME_OPERATOR_IDS` (liste d'identifiants Discord de l'exploitant, séparés par des virgules). Sans cette variable, scan et clean sont bloqués. Clean exige également tous les serveurs connus disponibles et aucune utilisation du gestionnaire de shards détectée, puis crée une sauvegarde avant suppression. N'utiliser qu'avec une seule instance ayant la visibilité de tous les serveurs. Ce n'est pas un contrôle de disponibilité inter-processus.
- Les rapports partagés vérifient les permissions effectives des rôles et les dérogations individuelles. @everyone doit être privé, aucun rôle non-staff non administrateur ne doit pouvoir voir le salon. Les dérogations de membres individuelles autorisant la lecture (hors propriétaire et bot) et les fils sont volontairement refusées. Préférer un salon staff accessible par rôles configurés. Le dashboard `/prime` devient privé si le salon ne peut pas être vérifié. Les messages anciens déjà publiés ne sont pas effacés ni déplacés.
- `/check_id`, `/check_dispo` et `/rappel_dispo` vérifient aussi l'accès de l'acteur au salon source. Leurs rapports partagés nécessitent un salon staff vérifié. Les rappels explicitement envoyés aux joueurs restent autorisés dans les salons prévus, sous réserve des permissions de l'acteur.
- Les rôles d'avertissement doivent être modifiables par le bot, non gérés, non-staff, différents de @everyone et sans permission Discord propre (bitfield zéro), comme les rôles de récompense MVP. Les configurations existantes non conformes bloquent les actions disciplinaires concernées au lieu de modifier des rôles sensibles. Vérifier la hiérarchie. Les droits issus de dérogations de salons doivent être contrôlés séparément par l'administrateur.
- La matrice de permissions personnalisable par responsabilités n'est pas encore implémentée. Les accès restent fondés sur Administrateur et les rôles staff configurés.

## Export détaillé de configuration (nouveau)

La commande `/export_config` conserve sa définition et produit deux pièces jointes privées :

- `prime_<serveur>_<date>.json` : les clés historiques `version` et `guilds` (configuration normalisée du serveur courant), ainsi que les métadonnées d’export, les réglages effectifs du module MVP, les paramètres de la dernière composition de chaque équipe et l’inventaire Discord.
- `prime_<serveur>_<date>_rapport.txt` : rapport en français, avec horaires, noms et identifiants des rôles et salons, automations par équipe, avertissements, liens des messages de disponibilités, paramètres MVP, convocations et références à contrôler.

L’inventaire est construit depuis le cache Discord, sans requête globale de membres. Une référence non résolue ne signifie pas nécessairement qu’elle a été supprimée. Les administrateurs obtiennent les rôles et salons présents dans le cache, les permissions de rôles et les dérogations de salons par rôle. Le staff non administrateur obtient uniquement les rôles configurés et les salons accessibles (hors fils). Les dérogations nominatives ne sont pas exportées, seul leur nombre est indiqué aux administrateurs.

Les votes individuels, listes de joueurs des compositions, pseudos, historiques de discipline/disponibilités, journaux et secrets d’environnement ne font pas partie de cet export. Les identifiants de configuration restent présents. Les horaires des compositions sont des constantes du code ; le rapport distingue le fuseau local du runner et Europe/Paris pour le rapport effectif et l’affichage MVP. L’export ne modifie aucun réglage. Le JSON enrichi n’est pas une sauvegarde restaurable intégralement : la restauration des autres modules reste du ressort des sauvegardes CONTROL. Ne pas remplacer `servers.json` par ce rapport enrichi.

Si CONTROL est déjà installé, seuls `src/commands/export_config.js` et `src/core/configExport.js` sont nécessaires au fonctionnement de cette extension ; le fichier `tests/control.js` actualise les tests. Aucun redéploiement slash supplémentaire n’est requis pour cet export ; redémarrer le bot après mise à jour. Pour une première installation CONTROL, suivre les étapes complètes ci-dessus.

## Journal du staff

`/control` et `/prime` > Journal staff affichent en privé jusqu'aux 20 dernières actions instrumentées du serveur, dans les deux derniers Mio du journal. Les actions couvertes comprennent les configurations, exports, publications de compositions, lancements de MVP, certaines opérations de discipline, de rappel et de pseudo. Ce n'est pas encore un journal exhaustif ni infalsifiable. Aucun choix de vote individuel n'y est ajouté. Le stockage MVP existant conserve cependant les votes et leurs auteurs pour permettre de les modifier : l'exploitant ayant accès aux fichiers peut les lire.

## Sauvegardes et données

Sans modification des variables, les chemins historiques restent identiques (`src/config`, et `PRIME_MVP_FILE` si déjà défini). Sauvegarde quotidienne au démarrage puis vérification toutes les heures, date UTC, 14 sauvegardes quotidiennes conservées. Les sauvegardes manuelles et avant setup/nettoyage ne sont pas purgées automatiquement : surveiller l'espace disque. Aucun fichier de sauvegarde global n'est envoyé sur Discord. Les fichiers sauvegardés contiennent les configurations, pseudos, discipline, archives de disponibilité, compositions et MVP, ainsi que le journal. Ce sont des données confidentielles. Les permissions locales sont restrictives, mais les sauvegardes ne sont pas chiffrées. Elles ne couvrent pas les images Discord, les messages/rôles sur Discord, les secrets d'environnement ni les ressources externes.

### Volume Railway (optionnel mais recommandé)

- Monter un volume persistant, par exemple `/data`.
- Copier les **vrais fichiers de production** : `servers.json`, `pseudos.json`, `discipline.json`, `dispoHistory.json`, `mvp.json`, `primeAudit.jsonl` (seulement ceux existants), et éventuellement les sauvegardes, vers le volume. Ne pas écraser les données du volume par des fichiers de test ou du dépôt. Si `PRIME_MVP_FILE` est déjà configuré, le chemin correspondant reste prioritaire : sauvegarder ce fichier également et modifier cette variable uniquement après migration de son contenu.
- Définir `PRIME_DATA_DIR=/data` après avoir copié `servers.json`. Un démarrage avec un chemin explicitement configuré mais sans `servers.json` est volontairement refusé. Pour un serveur neuf, créer explicitement un `servers.json` initial valide au format `{"version":5,"guilds":{}}` uniquement s'il n'existe aucune donnée à conserver.
- `PRIME_BACKUP_DIR=/data/backups` est facultatif (par défaut : `backups` sous le répertoire des données). Les sauvegardes sur le même volume protègent d'une corruption logique, pas de la perte de ce volume. Conserver une copie chiffrée hors Railway.
- Une seule instance active du bot : les fichiers JSON ne sont pas une base transactionnelle multi-instance. Les écritures sont faites par fichier via remplacement atomique ; la corruption JSON n'est plus traitée comme une base vide.

### Outil de sauvegarde local (exploitant seulement)

Dans un environnement ayant le volume et les mêmes variables que le bot, **bot arrêté**, utiliser :

```bash
npm run backup -- list
npm run backup -- create
npm run backup -- verify NOM_SAUVEGARDE
npm run backup -- restore NOM_SAUVEGARDE --bot-arrete
```

La restauration est globale et hors ligne. Elle vérifie les empreintes SHA-256, sauvegarde les octets actuels (y compris les fichiers corrompus) dans `rescue-...`, puis restaure les fichiers. Les fichiers qui n'existaient pas à la date de la sauvegarde sont supprimés de la base active, après copie de secours. Une interruption système en plein milieu peut laisser une restauration partielle ; garder les copies originales et ne redémarrer qu'après vérification. La restauration des JSON ne remet pas les rôles, réactions et messages Discord à leur état antérieur. Réconcilier manuellement les compositions et MVP actifs après restauration. Ne jamais lancer la restauration pendant que le bot écrit. L'option `--bot-arrete` est une confirmation de l'opérateur, pas un verrou du processus.

## Tests

`npm run validate` : 65 fichiers JavaScript contrôlés, aucune erreur de syntaxe ; configuration JSON valide.
`npm test` : six contrôles de stabilité, scénarios FLUIDITY et CONTROL réussis. CONTROL teste le véritable handler d’export avec des objets Discord simulés (deux fichiers, réglages MVP, deux équipes, restrictions de visibilité, permissions administrateur, absence des votes et isolation interserveur), les dérogations de salon, l'isolation du journal, la liste opérateur, la sauvegarde quotidienne, la restauration après corruption, le contrôle d'intégrité et le refus d'un chemin invalide. Les tests utilisent des répertoires temporaires.

Aucune connexion Discord/Railway effectuée. Discord.js n'est pas installé dans l'environnement de développement local ; les interactions et permissions sont simulées, pas testées sur la plateforme. Ce patch ne garantit pas une sécurité exhaustive. Contrôler les logs et conserver une sauvegarde avant déploiement.

## Rapport de convocation — tous les répondants

Le bouton Rapport sous la composition et depuis `/prime` inclut désormais tous les utilisateurs humains ayant réagi avec ✅, ❌ ou 🎽, même hors composition. Les répondants externes sont marqués « Hors compo ». Seuls les convoqués sans aucune de ces trois réactions apparaissent dans Sans réponse ; les réactions multiples sont regroupées séparément. Les compteurs distinguent les convoqués et les répondants uniques. Le rapport reste privé, réservé au staff, sans ping et sans récupération intégrale des membres. Les longs rapports sont répartis sur plusieurs messages privés. Le rapport depuis `/prime` n'écrase plus le menu. Les tests FLUIDITY couvrent également la classification, les bots, la pagination, les permissions et l'échec de lecture des réactions.

Si l'extension EXPORT COMPLET est déjà installée, remplacer uniquement `src/commands/compo.js` et `src/core/fluidity.js` pour ce correctif, puis redémarrer. Le fichier `tests/fluidity.js` contient les tests mis à jour. Aucun redéploiement slash supplémentaire. Si elle n'est pas encore installée, ajouter aussi `src/commands/export_config.js` et `src/core/configExport.js` (et `tests/control.js` pour les tests).
