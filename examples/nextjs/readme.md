# Next.js with a custom HTTP server

Use Node.js 26 and Yarn 4.19.0. From the repository root, install the library and example dependencies.

```sh
yarn install --immutable
cd examples/nextjs
yarn install --immutable
```

Create `.env` in `examples/nextjs/` using the [Microsoft Entra ID settings](../../.github/azure.env.md). Register `http://localhost:8080/openid/callback` with the provider. If you change `NEXT_SERVER_PORT`, update the port in both the registered URI and `OPENID_REDIRECT_URIS`.

Run `yarn dev` from the example directory. Open [the application](http://localhost:8080) and select **About**. With `OPENID_SECURED_PATHS=/about`, the server prompts you to sign in before the page requests your profile from `/openid/userinfo`.

For a production build, run `yarn build` followed by `yarn start` in the example directory. The custom server waits for Next.js to initialize before listening.
