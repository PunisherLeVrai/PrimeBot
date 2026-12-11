# PRIMEBOT 3.6.0 — CLUB CONTROL (bêta 1)

## Installation
1. Conserver une sauvegarde des données persistantes Railway, en particulier mvp.json, servers.json et les historiques. Le patch ne contient aucune donnée de production.
2. Vérifier le déploiement Railway de main.
3. Redéployer les commandes slash : npm run deploy (nouvelles commandes /test et /export_club).
4. Republier /prime pour retrouver l'accueil CLUB CONTROL. Les anciens boutons /moi et /prime restent compatibles.
5. Contrôler le fonctionnement sur Discord, avec des comptes joueur, staff et administrateur. Ne pas utiliser npm run nuke ni refaire /setup.

## Retrait des déclarations
Dans /moi > Mes déclarations, choisir une déclaration en attente ou validée, puis confirmer le retrait. Le propriétaire du dossier et son équipe sont vérifiés à chaque action. Les sessions clôturées et les dossiers refusés ou déjà retirés ne peuvent pas être modifiés. Les déclarations de dates passées sont retirables uniquement lorsqu'une session de cette date existe encore et n'est pas clôturée. Le statut initial et l'heure du retrait restent dans l'historique. Un message sans motif privé est envoyé au salon de rapport de l'équipe ou au salon staff général uniquement si les permissions effectives de ce salon sont vérifiées. Si aucun salon vérifié n'est disponible ou si l'envoi échoue, le retrait reste visible dans les déclarations et le journal ; le joueur est informé que la notification n'a pas été envoyée. Aucune sanction n'est modifiée.

## VOCAL CONTROL V2
Dans /prime > Mon club > Sessions & horaires, configurer le salon vocal, la tolérance (0 à 30 min) et activer le suivi vocal après avoir informé les joueurs. Le suivi est OFF par défaut. Le contrôle automatique ponctuel existant reste indépendant du suivi V2.

Le bot observe les joueurs de la composition publiée le jour même dans une session ouverte, jusqu'à la fin prévue le même jour. Les événements Discord de changement de salon et les observations toutes les minutes alimentent le dossier. Le rapport distingue :
- premier et dernier relevés de présence, dernière sortie observée ;
- présence dans le salon prévu, autre salon ou non connecté au dernier relevé ;
- entrées et sorties confirmées par événements, temps estimé dans le salon ;
- intervalles non vérifiables en cas de reconnexion du bot, trou de suivi ou changement de composition/salon ;
- écart entre première présence observée et rendez-vous, avec tolérance ;
- sortie avant l'heure de fin observée, à vérifier ; déclarations validées.

Un premier relevé tardif n'est pas une preuve d'heure d'arrivée. Aucun temps antérieur au début des observations n'est inventé. Aucune présence en vocal ne prouve la participation à un match. Aucun audio n'est enregistré. Le suivi ne concerne pas les joueurs hors composition. L'historique par joueur conserve jusqu'à 120 événements récents (compteur des événements non conservés). Les données détaillées et les dossiers sont stockés dans mvp.json, couverts par les sauvegardes CONTROL. La rétention des dossiers et sessions n'est pas encore configurable.

Ma soirée > Contrôle vocal affiche le suivi détaillé s'il existe ; un contrôle instantané reste disponible. L'historique vocal est aussi accessible via Toutes les actions. Les salons sources sont revérifiés avant l'affichage. Le bilan de session comporte une synthèse du suivi disponible. Le ZIP complet comporte les joueurs observés, y compris les anciens convoqués retirés de la composition.

Relances vocales : action manuelle avec confirmation, du rendez-vous à la fin prévue, par DM aux convoqués hors vocal ; les déclarations en attente ou validées sont exclues. Une réservation persistante limite les tentatives à une par joueur/équipe/session toutes les 15 minutes. Aucune relance automatique, aucun avertissement vocal automatique. Le suivi après minuit et la fin configurable le lendemain restent hors de cette bêta (les sessions existantes sont organisées par date civile).

## TEST CENTER
/prime > Mon effectif > Joueurs en test, ou /test. Sélection native d'un membre, équipe, postes, plateforme, durée de 1 à 90 jours, responsable (créateur du dossier). Un seul dossier actif par joueur et équipe. Évaluations 0-10 (niveau, communication, placement, mentalité, assiduité), commentaire, historique. Décisions manuelles : recruter, prolonger, dépannage, refuser. Aucune expulsion ni modification automatique des rôles. Les statistiques sont dérivées des archives de sessions disponibles : convocations, suivi vocal, temps observé, écarts, déclarations validées ; elles ne mesurent pas la participation réelle aux matchs.

Réglages administrateur par équipe : sélectionner un rôle Test distinct et non privilégié, puis l'attribuer explicitement dans un dossier actif après confirmation. Le rôle n'est pas retiré automatiquement en fin de test ; les accès par dérogations de salons doivent être vérifiés. Les rappels d'échéance sont OFF par défaut. Activés, ils envoient le nombre de dossiers à traiter à partir de 09h Paris, au plus une tentative quotidienne par équipe, dans un salon staff vérifié. Aucun nom ni motif privé dans ce rappel. L'onglet Échéances reste utilisable même sans notification.

## PRIME EXPORT V3
Administration > Export activité / complet, ou /export_club.
- Configuration : conserve /export_config (JSON + TXT), enrichi des réglages vocaux et Test Center.
- Activité (staff) : ZIP agrégé, sans noms de joueurs, notes privées ni résultats non publiés.
- Complet (administrateur) : ZIP nominatif, JSON structurés et CSV pour effectif et contrôle vocal, manifeste et rapport TXT. Configuration, rôles/salons, automations, archives disponibilités, compositions, sessions, suivi vocal, MVP publiés, discipline, déclarations, joueurs tests, journal staff.
- Périodes : aujourd'hui, 7 jours, 30 jours, saison indicative depuis le 1er juillet, historique disponible. Équipe ou toutes. La configuration reste générale au serveur ; effectif, pseudos, discipline et journal staff ne sont inclus que dans le complet toutes équipes / tout historique.
- Aucune exportation de votes individuels, résultats provisoires, variables d'environnement, tokens ou données d'un autre serveur. Les notes saisies par le staff et les déclarations sont confidentielles. Les inventaires proviennent du cache, pas d'un chargement massif. Journal staff : 50 derniers événements dans les deux derniers Mio, sans détails libres.
- Limite : 8 Mio pour le ZIP et 40 Mio de texte avant compression ; en cas de dépassement, réduire le périmètre. Aucun fichier n'est tronqué silencieusement. Export en lecture seule ; ce n'est pas une sauvegarde restaurable.

## Validation
65 vérifications CLUB CONTROL, 119 SIMPLICITY et 40 ONE TOUCH réussies dans un environnement JS simulé. Le code exact de compression ZIP a été exécuté sous Node.js 22 et contrôlé avec un décompresseur indépendant (CRC et UTF-8). Les fichiers JavaScript ont été compilés pour vérifier leur syntaxe. tests/clubControl.js est ajouté à npm test, et tests/components.js étendu pour les panneaux et commandes. La suite npm test intégrale avec Discord.js réel et les interactions sur Discord/Railway restent à exécuter. Ne pas interpréter ces tests simulés comme une certification de production.
