# Branching

- `main`: production, always deployable. Changes arrive only by pull request from `develop` or `hotfix/*`.
- `develop`: integration branch for the next release.
- `feature/*`, `chore/*`, `fix/*`: short-lived, branched from `develop`, merged back by pull request.
- `hotfix/*`: branched from `main`, merged into both `main` and `develop`.

CI (typecheck, tests, build) must pass before merging. Use conventional commits (`feat:`, `fix:`, `chore:`). Never commit `.env`.
