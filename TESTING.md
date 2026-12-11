# Tester Kinshasa Flow 3D

Une version de test, à ouvrir sur votre téléphone. Rien n'est fusionné dans `main`.

## Mettre la version de test en ligne (une fois, environ 5 à 10 minutes)

1. Ouvrez Google Cloud Shell : https://shell.cloud.google.com
   avec le compte Google du projet où tourne le serveur d'itinéraires actuel.
2. Collez cette commande et appuyez sur Entrée :

   ```
   git clone -b phase-1 https://github.com/drnduwa/kinshasa-flow-3d && cd kinshasa-flow-3d && bash deploy/cloudrun.sh
   ```

3. Si Cloud Shell demande d'autoriser gcloud, acceptez.
4. À la fin, la commande affiche « Adresse de test : https://… ». Ouvrez cette adresse sur votre téléphone.

Pour mettre à jour après de nouveaux changements : `cd kinshasa-flow-3d && git pull && bash deploy/cloudrun.sh`.

## Quoi tester

- **Démo** : choisissez une destination (ex. « Échangeur de Limete »), puis « Démo (sans rouler) ».
  La voiture roule seule depuis le rond-point Mandela. Un embouteillage d'exemple apparaît vers le milieu du trajet,
  avec une alerte et, si un autre chemin est plus rapide, un itinéraire bis.
- **Conduite réelle** : « Démarrer » utilise votre GPS. Acceptez ou refusez le partage de position.
- **Mode 2D** : le bouton « 2D » enlève la 3D pour les téléphones lents.
- **Voix** : le bouton haut-parleur active les annonces en français.

Le badge « Trafic de démonstration » rappelle que les couleurs sont des exemples, pas des mesures.

## Ce que ça coûte

Cloud Run a une allocation gratuite de 2 millions de requêtes par mois par compte de facturation ;
un test reste bien en dessous. Le premier trajet après une pause peut prendre quelques secondes
(le serveur d'itinéraires se réveille).

## Supprimer la version de test

```
gcloud run services delete kinshasa-flow-3d-test --region us-central1
```
