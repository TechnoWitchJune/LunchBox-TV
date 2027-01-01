cd ~/LunchBoxTVProjectRoot/LunchBox-TV
nvm use              # Node 22, from .nvmrc
npm install          # first time only
npx vite build       # builds the renderer into dist/ (about 1 second)
npx electron .       # launches the app


cd ~/LunchBoxTVProjectRoot/LunchBox-TV
npx vite build
npx electron .