# `ResoBin` - Easily Share Course Material

## Requirements

*  React 17+

## Getting started

* Note: Enviroment variables are located [here](https://drive.google.com/drive/folders/1HCzepWZyzKJg0-yOyt4ZW46gO3z4-mHv?usp=sharing), and will only be accessible to the core developers.
* Before starting, make sure to [install yarn](https://classic.yarnpkg.com/lang/en/docs/install/#windows-stable). Also, **avoid** using npm in this repository.

### Development

* Clone this repository

  ```powershell
  git clone https://github.com/DevCom-IITB/ResoBin.git
  cd ResoBin
  ```

* Install dependencies:

  ```powershell
  yarn install
  ```

* Copy the environment variables to the base directory (current directory)
* Finally, run the development server:

  ```powershell
  yarn start
  ```

* The frontend server runs at [`http://localhost:3000`](http://localhost:3000), and might take a few minutes to start

### Production

* Build the project

  ```powershell
  yarn build
  ```

* Serve the `/build` directory using your webserver (Nginx or Apache)

### Run with Docker

For the frontend and API together, clone `ResoBin` and `resobin-api` into the
same parent directory. Run `docker compose up` from `resobin-api`, then open
[ResoBin](http://localhost:3000).

To run only the frontend with an API already listening at `http://localhost:8000`,
build and start the static Nginx image from this directory:

```powershell
docker build -t resobin:local .
docker run --rm -p 127.0.0.1:3000:80 resobin:local
```

Pass `REACT_APP_API_HOST`, `REACT_APP_SSO_CLIENT_ID`, or
`REACT_APP_SSO_REDIRECT_URI` as Docker `--build-arg` values when needed. React
embeds these public settings at build time.
