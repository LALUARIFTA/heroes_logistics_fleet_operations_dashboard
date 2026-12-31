# Heroes Logistics & Fleet Operations Dashboard

Dibuat oleh [Lalu Arif Trasna Ashari](https://github.com/LALUARIFTA) · [Portofolio](https://porto.laluarif.site/)

A responsive frontend template for dispatch teams to browse shipments, inspect routes, manage fleet records, and review billing and analytics.

**[Open the live demo](https://laluarifta.github.io/heroes_logistics_fleet_operations_dashboard/)** · [Use this template](https://github.com/LALUARIFTA/heroes_logistics_fleet_operations_dashboard/generate)

## Preview

![Heroes Logistics dashboard with shipment cards, a status timeline, a route map, and fleet metrics](docs/images/dashboard-preview.png)

## Explore the demo

- Search and filter orders, switch between cards and table views, and inspect shipment details.
- Add or edit sample shipments, manifests, vehicles, and invoices. Review operational charts and route previews.
- Export a JSON backup or reset the workspace from the profile menu.

No sign-in or backend is required. The template starts with sample data; changes stay in the current browser and are not shared with other visitors. The basemap requires a connection to Esri’s tile service. Routes and metrics are illustrative, not live tracking.

## Run locally

Use Node.js 22.12 or newer (CI uses Node.js 24).

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. To try the production build locally, run `npm run build` followed by `npm run preview`.

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html` | Dashboard shell and entry point |
| `src/dashboard.js` | Views, charts, maps, and browser-local state |
| `src/data/demo.js` | Sample shipments, fleet, billing, and other demo records |
| `src/styles/dashboard.css` | Dashboard styling; theme colors live in `tailwind.config.js` |
| `public/images/` | Vehicle and profile images served with the site |
| `docs/images/` | README preview image |
| `.github/workflows/pages.yml` | Builds and deploys the site to GitHub Pages |

## Publish your own copy

1. On GitHub, select **Use this template** to create a repository.
2. In the new repository, open **Settings → Pages** and choose **GitHub Actions** as the source.
3. In **Actions → Deploy GitHub Pages**, select **Run workflow** on `main`. Later pushes to `main` deploy automatically.

For another static host, publish the `dist/` directory produced by `npm run build`.
