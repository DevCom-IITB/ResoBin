FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV HUSKY=0
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

ARG REACT_APP_API_HOST=http://localhost:8000/api
ARG REACT_APP_SSO_CLIENT_ID
ARG REACT_APP_SSO_REDIRECT_URI=http://localhost:3000/login
COPY . .
RUN DISABLE_ESLINT_PLUGIN=true npm run build

FROM nginx:stable-alpine
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/build /usr/share/nginx/html
