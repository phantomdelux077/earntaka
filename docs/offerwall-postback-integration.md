# EarnTaka generic offerwall postback contract

The provider manager currently supports one live generic callback adapter for **USD providers only**: **HMAC-SHA256 over the exact raw HTTP request body**. Other signing schemes and API-polling integrations are configuration-only and must remain disabled until a dedicated adapter is implemented and tested.

## Callback URL

`https://mfzdowwfbrwbnrliprsx.supabase.co/functions/v1/earntaka-provider-postback/{provider_id}`

Replace `{provider_id}` with the lowercase Provider ID shown in the admin panel.

## Request

- Method: `POST`
- Content types: `application/json` or `application/x-www-form-urlencoded`
- Maximum body: 16 KiB
- Signature: HMAC-SHA256 of the exact raw body bytes, hex or base64 encoded, sent in the configured HTTP signature header. The header may optionally prefix a hex digest with `sha256=`.
- The signature must be calculated before sending and the body must not be re-serialized or modified after signing.
- A postback signing secret of at least 16 characters is required. Store the same secret in the provider's configuration in EarnTaka.

## Required mapped fields for a credit

The configured offerwall URL template must include the literal `{user_id}` placeholder so the authenticated directory can substitute the signed-in user's EarnTaka UUID. The optional `{publisher_id}` placeholder is also supported.\n\nThe configured callback field names map to:
- User ID: the EarnTaka user's UUID (not email or username).
- Transaction ID: stable, unique provider transaction identifier.
- Reward amount: positive numeric amount in the configured provider currency.
- Completion status: exactly the configured success value.
- Currency: the provider must be configured for USD; if a currency field is sent, it must match USD. The signed callback also records the provider receivable in the USD finance ledger.

The callback may use JSON or form fields. Dot-separated field paths are supported for nested JSON objects.

Example JSON body (illustrative only):
```json
{
  "user_id": "00000000-0000-4000-8000-000000000000",
  "transaction_id": "provider-tx-123",
  "amount": "0.50",
  "status": "1",
  "currency": "USD"
}
```

## Reversals

Send the original transaction ID and the configured reversal status value, signed with the same method. EarnTaka finds the original credited transaction and posts a matching negative ledger entry. Unknown transactions are rejected. A reversal can only be applied once.

## Idempotency and security

- Provider must be enabled and marked adapter-ready by the server after HMAC configuration and secret validation.
- HMAC signature is verified before any reward operation.
- Optional source IP allowlist is checked against Cloudflare's `CF-Connecting-IP` header.
- Provider transaction IDs are unique; duplicate credit and reversal callbacks do not create extra ledger entries.
- Reward credit and event recording happen in one database transaction.
- Callback failures are returned as non-2xx responses so providers can retry.
- Never send API keys or provider secrets in callback payloads.

## Important integration limits

This generic contract is not a universal plug-and-play adapter for every offerwall. A provider must explicitly support sending the configured fields and an HMAC-SHA256 signature of the exact raw body in a header. If its signature algorithm, canonicalization, field mapping, authentication, or callback protocol differs, a provider-specific adapter is required. Do not enable such a provider until that adapter has been built and tested with the provider's official documentation and credentials.
