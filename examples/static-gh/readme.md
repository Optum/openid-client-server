# Static HTML with GitHub OAuth

Use Node.js 26 and Yarn 4.19.0. From the repository root, install the library and example dependencies.

```sh
yarn install --immutable
cd examples/static-gh
yarn install --immutable
```

Create `.env` in `examples/static-gh/` using the [GitHub OAuth App settings](../../.github/github.env.md). Register `http://localhost:8080/openid/callback` with the provider. If you change `NEXT_SERVER_PORT`, update the port in both the registered URI and `OPENID_REDIRECT_URIS`.

Run `yarn dev` from the example directory. Open [the application](http://localhost:8080) and select **About**. With `OPENID_SECURED_PATHS=/about`, the server prompts you to sign in before the page requests your profile from `/openid/userinfo`.

Keep browser assets in `public/` and the `.env` file in the example root. Select **Sign out** to end the local session.

The optional **Gadgets** page requests `/api/gadgets`. To use it, set `OPENID_PROXY_PATHS=/api` and point `OPENID_PROXY_HOSTS` at an API that serves `/gadgets` and accepts this provider's access token.
