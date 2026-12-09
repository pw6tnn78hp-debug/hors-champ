# HORS CHAMP. — v0.1

PWA personnelle, sans dépendances ni API payante. Interface française, fuseau Bruxelles. L'édition affichée change chaque lundi. Pas de notification automatique.

## Essai local sur Mac
1. Décompresser le ZIP.
2. Ouvrir Terminal, saisir `cd ` puis glisser le dossier hors-champ dans Terminal et valider.
3. Exécuter `python3 -m http.server 8000`.
4. Ouvrir http://localhost:8000 dans Safari. Ctrl+C arrête le serveur.

## Publication gratuite (GitHub Pages)
Créer un compte GitHub et un dépôt public nommé `hors-champ`. Dans le dépôt, Add file > Upload files : téléverser le contenu du dossier (pas le dossier lui-même). Pour inclure le dossier caché `.github`, utiliser Git ou créer le fichier `.github/workflows/collect.yml` via l'éditeur GitHub. Settings > Pages > Deploy from a branch > main / root > Save. Ouvrir l'adresse fournie par GitHub Pages. Les données publiées dans events.json sont publiques ; ne jamais y mettre de données privées ou de secrets. Les favoris restent dans le navigateur. Les quotas et conditions de GitHub peuvent évoluer.

Sur iPhone/iPad : ouvrir cette adresse dans Safari, Partager > Sur l'écran d'accueil. Sur Mac (Safari récent) : Fichier > Ajouter au Dock. HTTPS est nécessaire pour le service worker hors localhost.

## Données
La base initiale est volontairement vide : aucun événement fictif n'est présenté comme réel. Ajouter des événements avec le bouton prévu, ou remplir events.json avec des événements vérifiés. Exemple de structure (fictif, à ne pas publier comme réel) :

```json
{"events":[{"id":"exemple-1","title":"Exemple fictif","start":"2027-01-15","venue":"Bruxelles","categories":["Art"],"tags":["exposition"],"price":null,"description":"Exemple de structure","url":"https://example.org","time":"19:00"}]}
```

Catégories : Cinéma, Scène, Festivals, Art, Artisanat, Concerts, Nuit, Culture. `end` facultatif = dernier jour inclus dans l'affichage. Prix null = inconnu. URL officielle obligatoire pour les imports. Les dates doivent être ISO YYYY-MM-DD. Le collecteur générique accepte des flux JSON respectant ce format : ajouter {"name":"identifiant-source","url":"https://..."} dans le tableau sources.json. Aucun flux réel n'est configuré ou vérifié. Les adaptateurs propres aux sites bruxellois restent à développer. Le workflow GitHub Actions tente une actualisation quotidienne à 04:15 UTC si activé ; son horaire n'est pas garanti. Sans source, il conserve la programmation existante. Il ne fait pas de déduplication inter-sources. Vérifier les conditions d'utilisation des sources avant intégration.

## Agenda et préférences
Le bouton Agenda exporte un ICS journée entière (horaire textuel en description, pas de synchronisation). Ouvrir le fichier dans Calendrier Apple ; le comportement iOS dépend du navigateur et de la version. Les favoris augmentent le poids des tags, « Moins comme ça » les réduit et masque la fiche. Les données sont locales, sans compte ; exporter/importer une sauvegarde JSON pour transférer manuellement les préférences. Ne pas importer de sauvegardes non fiables.

## Limites / suite
Pas de flux réel, pas de notifications, pas de synchronisation multi-appareils, pas de recherche sémantique, pas de carte, pas de vérification des places ni de classement éditorial automatisé. Le classement actuel repose sur les tags et la date. Les fichiers JavaScript ont été vérifiés syntaxiquement ; le comportement sur appareils Apple et le déploiement GitHub restent à tester.
