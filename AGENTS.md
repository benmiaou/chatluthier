# AGENTS.md — ChatLuthier

Instructions et notes persistantes pour les agents travaillant sur ce projet.

## Conventions de travail

- **Ne pas committer automatiquement** — attendre une demande explicite de l'utilisateur.
- Toujours lire un fichier avant de l'éditer.
- Respecter le style existant (Prettier, ESLint — hooks Husky en pre-commit).
- Tests : `npx jest --config jest.config.cjs` (backend + frontend).

## Architecture

- **Frontend** : React + TypeScript + Mantine (`src/`), Vite.
- **Backend** : Node.js + Express + SQLite (`srv/`), CommonJS.
- **DB** : SQLite via `srv/database/db.js` (singleton). Tables : `ambiance_sounds`, `background_sounds`, `soundboard`, `users`, `user_sound_overrides`, `user_presets`, `user_sound_orders`, `sound_requests`.
- **Auth** : JWT en cookies httpOnly (`accessToken` 1h, `refreshToken` 7j/365j). Secret dans `.env` (`ACCESS_TOKEN_SECRET`) ou `srv/Tokens`.
- **Upload** : multer, fichiers dans `uploads/` puis déplacés vers `srv_sound_data/`.

## Points d'attention / pièges connus

- **`logger.access()`** existe dans `srv/utils/logger.js` — ne pas le supprimer, `checkSession`/`refreshToken`/`logout` en dépendent (régression testée dans `tests/jest/unit/logger.regression.test.js`).
- **Tous les `fetch()` côté frontend doivent avoir `credentials: 'include'`** — sinon les cookies JWT ne sont pas envoyés. Un test de scan source vérifie ça (`tests/jest/frontend/modals.regression.test.tsx`).
- **Endpoints protégés** : vérifier `verifyjwt(req.cookies.accessToken)` + `payload.userId === userId || payload.isAdmin`. Helper partagé : `verifyUserAccess(req, userId)` dans `soundController.sql.js`.
- **`updateMainPlaylist` supprime et réinsère toute la catégorie** — le frontend doit envoyer la liste complète, pas filtrée.
- **Ne jamais mocker le logger dans les tests de régression auth** — ça masque les bugs de méthodes manquantes. Voir `authController.regression.test.js`.

## Commandes utiles

```bash
npm run dev              # serveur backend seul (port 3000)
npm run dev:watch        # frontend Vite + backend nodemon
npx jest --config jest.config.cjs              # tous les tests
npx jest --config jest.config.cjs --selectProjects backend   # backend seul
npx tsc --noEmit         # check TypeScript
npx eslint . --ext .ts,.tsx,.js,.jsx  # lint
```

## Fichiers de seed / restore DB

- `srv/srv_data/*.json` : données source pour restaurer les tables si besoin.
- `npm run db:backup` : snapshot de la DB SQLite.
