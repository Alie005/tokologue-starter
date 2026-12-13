# Tokologue Product Requirements Document

**Baseline:** Reviewed product direction for initial implementation  
**Status:** Working product baseline — confirm against the latest approved full PRD before expanding scope.

## 1. Product overview

Tokologue is a digital catalogue and order-management platform for businesses and independent sellers. It helps sellers present products, receive structured orders, manage inventory and update order progress.

Tokologue complements social and messaging platforms rather than replacing them. Sellers bring their audience; Tokologue provides the catalogue and order-management workflow.

## 2. Product boundaries

Tokologue:
- Provides seller shops and shareable product/catalogue pages.
- Supports customer discovery and guest checkout.
- Supports seller-managed orders and optional inventory tracking.
- Provides private guest order tracking (Phase 9; not implemented in Phase 7).

Tokologue does not:
- Process customer payments for products.
- Provide delivery or fulfilment services.
- Replace WhatsApp or social media conversations.
- Require customers to create accounts.

Buyers and sellers arrange payment and delivery independently.

## 3. Main experiences

1. Seller dashboard.
2. Customer discovery and shop browsing.
3. Customer ordering and guest order tracking.

Both a central discovery directory and standalone shareable shop/catalogue links are core experiences.

## 4. Seller accounts and shops

- One seller account can manage unlimited shops.
- Each shop has its own identity, public URL, catalogue, inventory and orders.
- Shop creation does not automatically publish it.
- Shop lifecycle and subscription status are separate.
- Shop states: Draft, Published, Unlisted, Temporarily closed, Suspended and Deleted.
- Unlisted shops remain accessible through direct links but are excluded from central discovery.
- Temporarily closed shops remain visible but cannot accept new orders.
- A shop name can change without changing its stable public URL.
- A one-time 30-day trial begins when the seller explicitly publishes their first shop.
- Running shops are paid. Extended sales-record retention is a paid add-on.
- Subscription expiry must not delete shops or existing orders. New order acceptance/placement behaviour must follow the subscription policy; existing order fulfilment and access must be preserved.

**Implementation default to validate:** shops published during the initial 30-day trial window are covered by that trial.

## 5. Products and inventory

Products support a name, description, price in KES, images, optional category, tags/keywords, availability and optional variants.

Variants may have their own price, stock quantity and SKU.

Inventory can be:
- Tracked: stock is maintained by Tokologue.
- Untracked: customers can order without a platform stock limit; the seller manages availability.

Rules:
- Stock is deducted only when the seller accepts an order.
- Acceptance must fail if any tracked item is unavailable.
- Multi-item acceptance and all stock deductions are all-or-nothing.
- Zero-stock products may remain visible but cannot be ordered.
- Sellers may manually adjust stock.
- Product and inventory history must be retained.
- Product edits must not alter historical order snapshots.
- Product prices may change for future orders; existing orders retain the submitted price.
- Hidden, archived and deleted product states must be handled distinctly.

**Implementation defaults to validate:** up to 8 images per product, 5 MB per image, JPEG/PNG/WebP.

## 6. Customer discovery

- Global discovery searches published products in published shops.
- Shop-specific search searches only that shop's catalogue.
- Hidden and archived products are excluded from discovery.
- Out-of-stock products may remain visible with ordering disabled.
- Unlisted shops are excluded from central discovery but accessible by direct URL.
- Product pages show product information, images, price, variants, availability and shop identity.
- Customers can browse more products from the same shop.
- Wishlist entries may be created for unavailable products; wishlists do not reserve stock.

## 7. Checkout and guest ordering

- Guest checkout; no customer account.
- Customer provides name and WhatsApp number.
- WhatsApp number is required, validated and normalized (Kenyan local and international formats). No OTP or SMS verification is required.
- WhatsApp communication is seller-initiated and manually sent by the seller (prefilled click-to-chat only; no WhatsApp Business API or automated sending).
- Checkout does not reserve or deduct inventory. Stock is deducted only when the seller accepts the order (Phase 8).
- Successful submission returns the order reference and a minimal confirmation summary in-session only. There is no anonymous order-reference lookup and no public order-details endpoint in Phase 7.
- One order contains products from one shop only.
- Customers may order multiple products/variants from that shop.
- Fulfilment is delivery or customer collection.
- Delivery details and optional order notes are collected as appropriate.
- Order submission creates a Pending order; it is not seller acceptance.
- Checkout revalidates prices and availability.
- If a price changed while the cart was open, the customer must accept the updated price.
- Delivery fees must be clearly distinguished from product subtotal. Delivery fees are not configured in Tokologue: do not present delivery as free; explain that the seller will confirm any applicable delivery charge before fulfilment.

## 8. Order management (Phase 8 — implemented on staging)

Core statuses:
- Pending
- Accepted
- Rejected
- Processing
- Ready for collection
- Out for delivery
- Completed
- Cancelled
- Cancellation requested (seller-recorded after customer contact; seller approves or rejects)

Rules:
- Sellers manage orders from a combined dashboard with shop-level filters.
- Order status changes are recorded with timestamp and actor.
- Sellers accept or reject whole orders; no silent partial acceptance.
- Sellers may cancel accepted orders with a reason.
- Customers may request cancellation; seller approval is required where preparation or delivery has begun. In Phase 8 the request is recorded by the seller after customer contact by WhatsApp/phone (no public customer cancellation endpoint; customer self-service remains Phase 9).
- A pending cancellation request should prevent the seller from accepting the order until it is resolved (enforced server-side in Phase 8).
- Acceptance deducts tracked stock atomically and all-or-nothing; cancelling an accepted order restores only previously deducted quantities, at most once.
- Every status change is appended to an append-only status history with timestamp and actor.
- Out for delivery means handed to the delivery provider.
- Completed means the seller believes the customer has received the goods. Customer confirmation can be recorded separately.
- Customers can report an order marked completed but not received.
- Cancellation stock restoration must be recorded and happen only once.

## 9. Guest tracking (Phase 9 — future; not implemented in Phase 7)

Phase 7 does not create tracking tokens, tracking pages, or any anonymous/public order lookup. Phase 7 confirmation is in-session only, returned directly from order submission. The requirements below are retained as the Phase 9 specification.

- Every order receives a unique private tracking link (Phase 9).
- Customers can view order status and relevant status history without logging in.
- Tracking tokens must be long, unpredictable and stored as hashes.
- Tracking access must not expose unrelated orders or unnecessary customer information.
- Sellers can retrieve/reissue a tracking link; compromised links can be revoked.

## 10. Notifications

The initial product uses seller dashboard order indicators and customer-initiated tracking page visits.

Do not implement automated email, SMS, or automated WhatsApp order/status notifications in the initial release. Tokologue does not require OTP verification at checkout. Customers provide a WhatsApp number, which sellers can use to initiate order-related communication. WhatsApp messages are seller-initiated, prefilled, and manually sent by the seller.

## 11. Trust and moderation

Customers can submit complaints through an order reference/tracking link without an account.

Complaints are allegations, not findings. Moderators investigate, record evidence and outcomes, and allow seller responses and appeals.

Public trust information must distinguish substantiated critical incidents, resolved service disputes and dismissed/unsubstantiated complaints. Do not present raw complaint counts as proof of misconduct or expose private customer details.

## 12. Administration

- Super Admin: full platform administration.
- Moderator: complaint and shop issue review within assigned permissions.
- Moderation actions must include reasons and audit records.
- Serious fraud may result in shop- or seller-account-level restrictions.
- Sellers can appeal moderation decisions.

## 13. Initial-release exclusions

- Customer accounts.
- Product payment processing by Tokologue.
- Delivery-provider integrations.
- Automated email/SMS/WhatsApp order notifications. (Seller-initiated, manually sent WhatsApp click-to-chat is allowed; no WhatsApp Business API/auto-send.)
- Public customer reviews.
- Seller team accounts.
- Microservices.
- External search infrastructure before PostgreSQL search proves insufficient.

## 14. Open decisions

The product owner should confirm these before the relevant feature is finalized:
- Standard sales-record retention duration and paid extensions.
- Subscription pricing, billing intervals and payment provider.
- WhatsApp contact is manual/seller-initiated (no provider integration). Delivery-fee configuration is not yet modeled; seller confirms any delivery charge before fulfillment.
- Exact grace-period behaviour after failed subscription renewal.
- Legal/privacy retention, deletion and export policies, including applicable Kenyan requirements.
- Final product image limits and any file-processing limits.
- Detailed product archive/delete restoration rules.
- Exact delivery-fee presentation and whether seller quoting is supported.
- Detailed complaint evidence retention and public incident display duration.

Where an implementation default is needed, document it and avoid irreversible assumptions.
