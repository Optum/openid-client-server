# Microsoft Entra ID

Register a web application with the redirect URI `http://localhost:8080/openid/callback`. Replace the application ID, client secret, tenant ID and session key below. Generate the session key with `openssl rand -hex 32`.

```dotenv
OPENID_CLIENT_ID=your-application-id
OPENID_CLIENT_SECRET=your-client-secret
OPENID_REDIRECT_URIS=http://localhost:8080/openid/callback
OPENID_SESSION_KEYS=replace-with-generated-key
OPENID_DISCOVERY_ENDPOINT=https://login.microsoftonline.com/your-tenant-id/v2.0
OPENID_SCOPE=openid profile email offline_access
OPENID_SECURED_PATHS=/about
```

Use a tenant-specific issuer. The `offline_access` scope requests refresh capability. If you enable the API proxy, configure the appropriate delegated permissions and scopes for that API. See the [proxy configuration](../readme.md#proxy-configuration).
