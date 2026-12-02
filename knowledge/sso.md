# Single sign-on

## Availability
SAML 2.0 SSO is available on Team and Enterprise plans. Pro workspaces use email and password or Google sign-in.

## Supported identity providers
Team admins can connect Okta, Microsoft Entra ID, or any SAML 2.0 identity provider. SCIM provisioning is included on Enterprise.

## Setting up SAML
Open Settings, choose Authentication, and download the service provider metadata. Upload it to your identity provider, map email and display name, then paste the IdP metadata URL back into Acme Cloud. Test with a single admin account before enforcing SSO for everyone.

## Enforcement
Admins can require SSO for all members and disable password login. Keep at least two admins with a break-glass account so a misconfigured IdP cannot lock the workspace out.

## Troubleshooting
Clock skew, a mismatched entity ID, or a missing email claim cause most failed logins. The authentication page shows the last error code, and support can decode it from the audit log.
