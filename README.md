# HORS CHAMP. Bruxelles · V0.4

Branche de travail develop. La V0.2 sur main et son adresse restent distinctes. Cette branche ne déploie rien sur Pages lors des tests de la PR.

## Démarrage

Python 3.11+ avec les fuseaux IANA et Node 20+ suffisent. Aucun paquet à installer.
Depuis le répertoire du projet, lancer les vérifications hors ligne.

```sh
python3 -m unittest discover -s tests
node --test tests/app.test.js
node --check appearance.js && node --check sw.js
```

Le dépôt contient un catalogue vide. La sauvegarde privée inclut la programmation dans events.json. Pour ouvrir l'application en local, lancer la commande suivante puis ouvrir http://127.0.0.1:8000/ dans le navigateur.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Pour actualiser le catalogue, utiliser uniquement les accès autorisés à agenda.brussels. Définir AGENDA_CLIENT_ID et AGENDA_CLIENT_SECRET dans l'environnement du processus puis lancer `python3 agenda_import.py`. Ne jamais les placer dans le navigateur, les journaux ou les fichiers versionnés. Ne pas publier les données sans vérifier les conditions de réutilisation. La source est créditée dans l'application. Les anciens collecteurs génériques restent désactivés.

Une collecte parcourt les pages séquentiellement, avec une pause de 300 ms entre pages, sans nouvelle tentative automatique en cas d'erreur. L'écriture est atomique après validation. La PR réutilise le catalogue du jour si le code d'import reste identique. Le déploiement Pages est réservé à main. Le lien privé de démonstration est une copie datée et indépendante.

Pour retraiter hors ligne un export normalisé de décembre 2026 antérieur au schéma 2, utiliser `python3 catalogue.py ancien.json events.json`. Cette conversion ne peut pas récupérer les champs écartés par l'ancien import.

## Catalogue et usage

- Les dates de début sont limitées à six mois calendaires. Les périodes déjà commencées conservent leurs vraies bornes. Une période ne garantit aucune ouverture quotidienne. Une heure source 00:00 reste à confirmer.
- Le classement utilise les libellés, les titres et quelques mentions précises de genre. Les activités sportives explicites sont exclues. Une sortie peut avoir plusieurs disciplines. Les rapprochements de séances s'appuient sur le titre, le lieu, la commune et des indices concordants. Des titres ambigus peuvent subsister.
- Le schéma 2 regroupe les séances. Chaque séance hérite du prix, du lien et de la disponibilité de sa fiche sauf valeur explicitement fournie. Un tarif inconnu reste distinct d'une gratuité. Les disponibilités sont celles du dernier relevé.
- Pour toi tient compte des choix explicites, des signets, des masquages, des dates et du lieu. Le début de liste varie les lieux et les disciplines. Les signets influencent le prochain classement. Tous donne accès au calendrier chronologique. Les hashtags sont recherchés à l'identique, sans accents.
- Les signets sont attachés à la fiche. Une séance se choisit avant l'export .ics. Les données utilisateur restent dans le navigateur et peuvent être transférées via export et import JSON. Les réglages graphiques sont propres à chaque appareil.
- Les visuels sont des compositions abstraites par discipline. Aucune affiche n'est demandée aux sites des organisateurs.

Les séries sans interruption de 28 jours et plus (7 si aucun horaire fiable), à lien, tarif et disponibilité constants, sont affichées comme périodes indicatives. L'export calendrier y est désactivé. Les dates sources restent dans le catalogue. Cette heuristique peut aussi regrouper une ouverture quotidienne réelle.

## Essai mobile

Ouvrir une sortie en touchant son titre ou le corps de la fiche. Les photos proviennent du champ media d’agenda.brussels, avec crédit lorsqu'il est renseigné. Une photo inaccessible disparaît. Une page informative principale et une billetterie distincte sont conservées si disponibles. Les anciennes URL de visit.brussels sont adaptées au chemin français avec leur identifiant source. Aucun contrôle automatique en masse des sites externes.

Le cœur augmente le poids des thèmes et du lieu. Le signet garde une fiche. Les thèmes se règlent directement dans la fiche ou dans Mes goûts. Les réglages sont immédiats et le mode compact masque les visuels, descriptions et hashtags de la liste.

Mon agenda conserve les séances choisies dans le navigateur. Le fichier .ics est un export ponctuel à ouvrir et valider dans le calendrier de destination. Les heures sont converties de Bruxelles vers UTC. Il n'y a pas de synchronisation avec les calendriers personnels. L’export du profil JSON inclut l’agenda et les cœurs.

### Recherche et fiches mobiles

La recherche en français se fait localement. Essayer « une expo d’art pour le week-end du 16 janvier à moins de 15 euros autour de Schaerbeek ». Les critères reconnus apparaissent sous la recherche. Le week-end couvre vendredi à dimanche. Les alentours sont une liste indicative de communes consultable dans « Zones incluses ». Les prix inconnus sont exclus du budget sauf demande explicite. Une période sélectionnée manuellement remplace celle de la phrase jusqu’à la prochaine saisie.

Artisanat rejoint Ateliers et reste accessible par #artisanat. Les fiches s’ouvrent au toucher et se ferment avec la croix ou par balayage vertical sur leur en-tête. Même geste sur les réglages et les goûts. « Film vendredi soir » filtre les séances datées à partir de 18 h. Les liens ouvrent le site indiqué dans le même onglet et peuvent être copiés.

### V0.3 en prévisualisation

Dans chaque discipline, filtrer par lieu et par genre. Les compteurs décrivent les fiches du catalogue à venir pour cette discipline et l’autre sous-filtre, indépendamment de la période et du texte recherchés. Les genres sont indicatifs et issus des tags et descriptions.

La recherche interprète notamment « concert de jazz vendredi après 19h », « vers 20h » (30 minutes de marge), « ce matin », « cet après-midi » et « stand-up cette semaine ». Les horaires inconnus sont exclus dès qu’une heure est demandée.

Shuffle sélectionne jusqu’à cinq titres distincts de la semaine en cours, sans les séances complètes ou déjà passées à heure connue. Les temps forts sont calculés localement à partir des informations de la fiche et de la proximité de la date. La sélection ne mesure pas la fréquentation. Les deux suggestions personnalisées utilisent goûts, likes et signets. La découverte privilégie une discipline différente. Sans préférences, la liste propose des sorties à explorer.

Le partage utilise le menu système et le lien externe de la séance, avec copie en solution de repli. Aucun compte ni service externe de recommandation requis.

### V0.4 · Sources directes

Le fichier direct.json contient une sélection datée, vérifiée le 15 décembre 2026 à partir des liens officiels de chaque fiche. Les prix sont ceux de la prévente standard observée, sans garantie de disponibilité. Les séances expirées sortent du catalogue au prochain import. CINEMATEK et Almine Rech sont des sélections manuelles. Les horaires du cycle CINEMATEK ont été recoupés avec https://cinematek.be/programme/calendrier.

Après intégration sur main, independent.py complète la collecte existante avec cinq pages d’agenda (Galeries, Botanique, Fuse, Recyclart, Xavier Hufkens). Chaque import lit au plus robots.txt puis une page par domaine, sans identifiant ni redirection, avec délai, taille et durée bornés. Aucun parcours des fiches individuelles. Une indisponibilité laisse les autres sources intactes. Les pages HTML peuvent évoluer. Les résultats par source figurent dans sources.direct.calendars et doivent être contrôlés avant de considérer la couverture comme stable. La prévisualisation privée utilise la sélection vérifiée sur une copie du catalogue, sans collectes en direct.

Le rapprochement conserve les identifiants Visit Brussels. Il exige un lieu concordant, recoupe les titres et les dates ou une URL précise, puis compare les séances. Les homonymes dans des lieux différents restent distincts. Un cas ambigu peut être écarté. Les vérifications ne garantissent pas la détection de tous les titres traduits ou modifiés.

### Explorer et organiser

Toucher la date de l’édition pour cinq choix hebdomadaires. Les choix évoluent avec les séances encore accessibles et les préférences. Ce soir utilise l’heure bruxelloise et exclut les horaires inconnus. Dernière chance se fonde sur la dernière date du catalogue, sans garantie de fin définitive. Les lieux suivis influencent le classement. Autour de moi utilise les coordonnées disponibles ou les points indicatifs d’une sélection de lieux. Le plan est schématique, les rayons de 2 et 6 km ne sont pas des itinéraires. La position reste dans la mémoire de la page.

À plusieurs génère une invitation de deux à cinq sorties. Les réponses se transmettent par lien, sans serveur. Ouvrir les réponses dans le navigateur d’origine, puis confirmer le décompte. Les sondages restent locaux et les identifiants sont visibles des destinataires. Un lien de prévisualisation exige le même accès privé. Un vote remplace le précédent pour le même identifiant de navigateur. Les sondages ne sont ni authentifiés ni adaptés aux décisions sensibles.

La reformulation expérimentale ne s’affiche que si le navigateur indique un modèle français déjà disponible. Seuls des critères prédéfinis sont acceptés, après confirmation. Aucune clé et aucun envoi à un service distant. La recherche ordinaire reste accessible.
