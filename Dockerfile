FROM apify/actor-node:22

COPY package.json ./
RUN npm install --omit=dev --omit=optional --no-package-lock

COPY . ./
CMD npm start --silent
