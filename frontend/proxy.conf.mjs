const { BACKEND_HOST = '127.0.0.1', BACKEND_PORT = '6060' } = process.env;
const target = `http://${BACKEND_HOST}:${BACKEND_PORT}`;

export default {
  '^/(api|komga)([/?]|$)': { target, xfwd: true },
  '^/ws([?]|$)': { target, ws: true },
};
