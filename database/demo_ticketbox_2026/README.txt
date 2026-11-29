Three independent Ticketbox-based local fixtures
===============================================

Imported into the configured local event_db on 2026-11-29:
114: [DEMO] HIỆN DIỆN - UPRIZE CONCERT
     12/12/2026 19:00-22:00 Vietnam; 35 seated tiers, 1,120 demo seats.
115: [DEMO] TÂM CONCERT: NƠI TA GẶP LẠI
     27/12/2026 20:00-23:00 Vietnam; 26 seated tiers, 832 demo seats.
116: [DEMO] SAY HI 2027
     26/12/2026 19:00-23:00 Vietnam; 4 standing tiers, demo capacity 320.
IDs may differ when importing into another database.

Run seed.sql in event_db after the existing schema has been initialized.
It creates data only in existing tables; it does not introduce new tables.
The script is transactional, serializes parallel imports, and skips existing slugs.
Existing events, orders, tickets, payments and bought seats are not overwritten.
It refuses to silently move a source schedule into the future once the event has passed.

Routes:
/events/ticketbox-demo-26725
/events/ticketbox-demo-26854
/events/ticketbox-demo-26866

Sources:
https://ticketbox.vn/hien-dien-uprize-concert-26725
https://ticketbox.vn/tam-concert-26854
https://ticketbox.vn/say-hi-2027-26866
Public detail API: https://api-v2.ticketbox.vn/gin/api/v2/events/{id}
Retrieved 2026-11-29. Only event facts and original media were imported;
the full promotional text was not copied into event descriptions.
sources.json records source URLs, ticket facts and SHA256 for each original asset.

Media:
17 original files, about 9 MB, in frontend/public/demo/ticketbox/{sourceId}/.
No artwork is borrowed from another event. Each event has its own hero/gallery.
UPRIZE and TAM have distinct portrait poster and landscape banner originals.
SAY HI's supplied primary artwork is landscape: its poster and banner fields use
that same official primary artwork rather than inventing a portrait poster.
Official seating-map images and available ticket-benefit/rule images are in each gallery.
Database URLs are frontend-relative /demo/ticketbox/... paths. Deploy these public
files with the frontend; they are not Cloudinary objects and have no deletion public ID.

Custom demo configuration:
- Capacities: each seated tier 4 rows x 8 seats; each standing tier capacity 80.
- No standing rows are created in seats. Every zone references its own event's ticket type.
- One private reusable template per event, with the correct ShapeJson/Rows/SeatsPerRow keys.
- Different stage geometry for the three events; interactive geometry is a simplified
  editable demo, not an exact reconstruction of the official venue seat map.
- Current application prohibits mixed seating: UPRIZE/TAM use the seated subset;
  SAY HI uses the standing subset. Original complete ticket inventory is not asserted.
- Actual names, prices, per-order limits and sales windows of selected source tiers are retained.
- Historical ended sale windows are Inactive. Unsold local demo allocations are not
  a claim about actual Ticketbox availability; source status is retained in tier descriptions.
- SAY HI sales begin at the source time 30/11/2026 10:00 Vietnam, so it must not be
  buyable before that time. UPRIZE/TAM have currently open demo sale tiers.
- Hold timeout: 10 / 12 / 8 minutes. Account limits: 4 / 4 / 2. Re-entry: NoReEntry.
- Virtual queue disabled; no invented pricing discount or customer refund policy.
- Published + Approved/version 1 are clearly labeled LOCAL FIXTURE states to exercise
  the app, not actual approvals or copied compliance documents. No legal evidence is forged.

Validation:
- Seed and rerun tested in a disposable database before local import.
- Three local events created; repeat is a no-op; unrelated event count preserved.
- Event quota = sum(ticket type quota) = sum(zone capacity).
- Seated zone capacity = exact seat-row count; standing zones have zero individual seats.
- Read successfully through the current EventService DTO mapping against the local database.
- Three browser detail-page tests use those real service DTOs with mocked HTTP transport;
  original media served from the production frontend build loaded successfully.
- API process was not started and no background notification worker was launched.
- Full pre-import event_db backup is private under .tmp/ticketbox-seed/event-before-seed.sql.

This is local test data; do not market or sell these fixtures as real inventory.
