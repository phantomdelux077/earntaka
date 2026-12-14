# EarnTaka TimeWall integration

## Placement setup (site-owner dashboard)

1. Create an **Offerwall (iFrame)** placement for `https://earntaka.pages.dev` (the normal website offerwall placement, not a Survey API placement).
2. Choose **Manual Redeem**. This matches EarnTaka's redeem-based credit flow, avoids tiny per-task callbacks, and follows TimeWall's minimum redeem behavior. TimeWall's placement type and redeem type are fixed after creation.
3. Set currency name to `COINS`, currency conversion rate to `80` units per USD, and disable decimals. EarnTaka credits the exact `currencyAmount` macro as whole coins; the separate `revenue` macro is recorded in USD.
4. Enable the sections you want users to access. Use the Direct Link after the placement is approved.
5. Configure the postback URL below. Keep the provider disabled in EarnTaka until the placement is approved and both credit and chargeback test callbacks pass.

TimeWall reviews each website before its first placement. The website URL, public name, placement type, and redeem type cannot be changed after creation. If the placement is rejected, it must not be enabled in EarnTaka.

## Direct offerwall URL

The configured template is:

`https://timewall.io/users/login?oid={publisher_id}&uid={user_id}`

EarnTaka replaces `{publisher_id}` with the placement ID and `{user_id}` with the authenticated member's immutable Supabase UUID. The same UUID is reused for every visit; never accept a user ID supplied by the browser.

## Postback URL

Use this exact HTTPS URL in TimeWall's Postback Setup (single line):

`https://mfzdowwfbrwbnrliprsx.supabase.co/functions/v1/earntaka-timewall-postback?user={userID}&amount={currencyAmount}&revenue={revenue}&txid={transactionID}&type={type}&hash={hash}&original_txid={original_txid}&withdrawid={withdrawid}&offername={offername}`

Macro names are case-sensitive and must be selected from TimeWall's Insert Macro panel. Save the private **Postback Hash** secret in EarnTaka Admin → Provider settings → TimeWall → Postback signing secret. It is encrypted at rest and never sent to the browser.

## Verification and accounting

- GET callbacks only.
- Required authentication: SHA-256 of the exact concatenation `userID + revenue + Postback Hash secret`. The exact revenue text is hashed before numeric conversion; do not round or pad it.
- `credit`: credit the positive integer `currencyAmount` coins and record positive USD `revenue`.
- `chargeback`: reverse the original credit identified by `original_txid`; negative amounts are required. EarnTaka verifies the negative coin and USD values match the original credit in full, then reverses it once. Mismatched or partial reversals are rejected rather than over-deducting a member.
- `hold`, `hold_cancelled`, and `non_payable_event`: acknowledge but never credit or deduct.
- Duplicate credit and reversal callbacks are idempotent.
- TimeWall's IP allowlist is not used as an authentication substitute. The signed hash is mandatory. If TimeWall provides sender IPs and a trusted ingress path is added later, IP filtering can be layered on top.
- TimeWall's monthly payment threshold and payout schedule are separate from EarnTaka's cleared-funds policy. TimeWall accrued revenue is not cleared cash until the payment is received and verified in EarnTaka Finance.

## Activation checklist

1. Placement status is Approved.
2. Placement ID is saved as Publisher / app ID in EarnTaka.
3. Currency rate is 80 COINS per USD and decimals are disabled.
4. Postback URL is saved in TimeWall.
5. Postback Hash secret is saved in EarnTaka.
6. EarnTaka Admin shows the adapter ready and approval status Approved.
7. TimeWall sends a test credit and chargeback; verify one credit, one reversal, no duplicate credit on refire, and a 2xx response.
8. Only then enable TimeWall in EarnTaka.

Official references: TimeWall's [placement approval requirements](https://help.timewall.io/en/articles/18487441-what-does-my-site-need-to-be-approved), [offerwall integration](https://help.timewall.io/en/articles/18487432-how-do-i-add-the-offerwall-to-my-site), [postback setup](https://help.timewall.io/en/articles/18487450-how-do-i-set-up-my-postback-url), [hash verification](https://help.timewall.io/en/articles/18487465-how-do-i-check-a-postback-really-came-from-timewall), and [postback event types](https://help.timewall.io/en/articles/18487453-what-do-the-postback-type-values-mean).
