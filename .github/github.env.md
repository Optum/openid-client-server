# GitHub OAuth App

Register a GitHub OAuth App with homepage `http://localhost:8080` and callback URL `http://localhost:8080/openid/callback`. Replace the three placeholders below in the example's local `.env`. Generate the session key with `openssl rand -hex 32`.

```dotenv
OPENID_CLIENT_ID=your-client-id
OPENID_CLIENT_SECRET=your-client-secret
OPENID_TOKEN_ENDPOINT_AUTH_METHOD=client_secret_post
OPENID_REDIRECT_URIS=http://localhost:8080/openid/callback
OPENID_SESSION_KEYS=replace-with-generated-key
ENABLE_OAUTH2=true
OPENID_SCOPE=read:user
OAUTH2_AUTH_ENDPOINT=https://github.com/login/oauth/authorize
OAUTH2_TOKEN_ENDPOINT=https://github.com/login/oauth/access_token
OAUTH2_USERINFO_ENDPOINT=https://api.github.com/user
OPENID_SECURED_PATHS=/about
```

The [GitHub example](../examples/static-gh/readme.md) reads the signed-in user's profile from GitHub. Its numeric `id` identifies the account. Use the scopes your application needs. See [GitHub's OAuth authorization flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).
