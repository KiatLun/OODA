/* The page's runtime settings. To deploy somewhere else, replace this one file (the Docker image writes it from its
   environment when the container starts): nothing else needs rebuilding.

   apiBaseUrl       Where the API's routes start. Keep it relative ("/api/v1") when the page and the API share one
                    origin: the dev server's proxy, nginx in front of both (the Docker image), or NestJS serving the
                    page. A full URL ("https://api.example.org/api/v1") works only if the API allows this page's
                    origin (CORS).
   requestTimeoutMs How long to wait for each answer before saying the API is too slow.

   Signing in (the API's Auth guard decides who may read; the page only carries what it is given):
   credentials      "same-origin" (the default) sends the browser's cookies to an API on this page's origin, so a
                    session cookie needs nothing more. "include" sends them to an API on another origin too: that API
                    must then answer with Access-Control-Allow-Credentials and this page's exact origin.
   authToken        A bearer token, sent as "Authorization: Bearer <token>". Usually a function, asked again on every
                    load, that reads the token wherever the app that signed the analyst in keeps it, e.g.
                      authToken: () => localStorage.getItem('access_token'),
   signInUrl        Where to send the analyst when the API answers 401. {returnTo} in it becomes this page's address,
                    e.g. "/login?returnTo={returnTo}". Empty: the page only says to sign in. */
window.OA_CONFIG = {
  apiBaseUrl: '/api/v1',
  requestTimeoutMs: 30000,
  credentials: 'same-origin',
  authToken: null,
  signInUrl: '',
}
