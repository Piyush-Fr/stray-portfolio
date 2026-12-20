# Piyush Thakur, portfolio

A portfolio you play through: a black cat walks from a neon rooftop into a sewer of old TVs (projects), a city of billboards (experience) and an overgrown factory (contact).

## Run it locally

Any static server works, for example:

    python -m http.server 5173

## Build and deploy

    npm install
    npm run build

`dist/` is the site to deploy: minified scripts and styles, the fonts, images and icons.
On Vercel, `vercel.json` already sets the build command, the output folder and long cache headers.
On any other static host, upload `dist/`.

Edit project and experience page text in `pages-data.js`.
