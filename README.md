# Scan de poche

Application web mobile pour photographier un document, le redresser, atténuer les ombres et réunir plusieurs pages dans un PDF. Les images et le PDF sont générés dans le navigateur. Les pages sont conservées en mémoire le temps de la session.

## Utilisation

Servez le dossier docs en HTTPS pour l'ouvrir sur un téléphone. Pour un essai sur votre ordinateur, lancez cette commande depuis le dépôt, puis ouvrez http://localhost:8000.

```sh
python -m http.server 8000 --directory docs
```

Prenez une photo ou importez une image. Ajustez le cadre si nécessaire, choisissez un rendu, puis ajoutez la page au PDF. Recommencez pour les pages suivantes avant de télécharger le fichier.

La détection automatique fonctionne mieux avec une feuille claire sur un fond contrasté. Les poignées se déplacent aussi au clavier avec les touches fléchées. Maj augmente la distance parcourue.

Le site est statique et ne nécessite ni installation de dépendances, ni compte utilisateur, ni serveur de traitement.
