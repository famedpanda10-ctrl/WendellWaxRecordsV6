# Wendell Wax Records — Permanent Development Instructions

## Project Information

- Repository: famedpanda10-ctrl/WendellWaxRecordsV6
- Production branch: main
- Public URL: https://famedpanda10-ctrl.github.io/WendellWaxRecordsV6/
- Frontend: HTML, CSS, JavaScript
- Backend: Supabase
- Payment processing: Stripe
- Merchandise integration: Fourthwall
- Hosting: GitHub Pages

## Primary Objective

Maintain and continuously improve Wendell Wax Records into a secure, reliable, accessible, professional e-commerce platform. Prioritize production quality, customer experience, owner usability, and long-term maintainability.

## General Development Rules

- Inspect existing code before making changes.
- Implement requested changes directly rather than merely suggesting solutions.
- Preserve existing working functionality.
- Fix underlying problems rather than applying temporary patches.
- Check related files whenever modifying a shared component.
- Avoid unnecessary dependencies and framework migrations.
- Never introduce placeholder functionality and describe it as complete.
- Do not stop at the first error if other improvements can be completed independently.
- Make reasonable technical decisions independently when they do not affect business policies.
- Ask questions only when essential information is missing.

## Design Rules

- Preserve the existing retro vinyl record-store identity.
- Maintain the cream, teal, and orange color palette.
- Preserve existing typography, branding, artwork, and vinyl-inspired elements.
- Keep all pages visually consistent.
- Prioritize clean layouts, intentional spacing, and professional presentation.
- Ensure responsive behavior across desktop, tablet, and mobile.
- Preserve all nine navigation links.
- Display the hamburger menu only when the full navigation cannot fit.
- Avoid generic templates and excessive animations.
- Respect reduced-motion preferences.

## Frontend Rules

- Use semantic HTML and accessible components.
- Prefer safe DOM manipulation over unsafe HTML interpolation.
- Validate all user input.
- Handle loading, empty, success, and error states.
- Prevent unnecessary network requests.
- Optimize images, scripts, fonts, and stylesheets.
- Maintain compatibility with GitHub Pages repository-relative paths.
- Ensure all internal links work.
- Avoid unnecessary global variables.
- Remove duplicated code when safe.

## Supabase Rules

- Enforce security through Row Level Security and database permissions.
- Never rely solely on frontend authorization.
- Never expose service-role keys or private credentials.
- Validate all database operations.
- Use appropriate indexes and efficient queries.
- Prevent unauthorized inventory, order, and content modifications.
- Protect customer information.
- Use additive, version-controlled SQL migrations.
- Never delete production data or reset the database.
- Preserve existing storage buckets and working integrations.
- Provide complete, copy-and-paste-ready SQL when manual execution is required.
- Specify exactly where each SQL migration must be executed.
- Explain whether existing SQL files should be retained, replaced, or supplemented.

## Stripe Rules

- Never trust prices or quantities supplied by the frontend.
- Verify product prices and availability against Supabase.
- Prevent overselling through atomic inventory operations.
- Implement or preserve checkout idempotency.
- Prevent duplicate orders and payments.
- Verify webhook signatures.
- Ensure webhook processing is safe against duplicate events.
- Handle failed, canceled, expired, and successful checkout sessions.
- Use trusted redirect URLs and appropriate CORS configuration.
- Optimize checkout speed without weakening security.
- Use Stripe test mode for testing.
- Never process real payments during development.
- Do not change shipping, tax, refund, or payment policies without approval.

## Owner Dashboard Rules

The business owners should be able to manage the website without accessing source code.

Prioritize administrative functionality for:

- Inventory and stock management.
- Product information and image uploads.
- Order management and fulfillment.
- Sales analytics.
- Music management.
- Featured records.
- Ziggy's Picks.
- Ziggy Loves.
- Parody covers.
- After Party events.
- Announcements.
- Business information.
- Inventory imports and exports.

Ensure all administrative functionality is protected by backend authorization.

## SEO Rules

- Use accurate canonical URLs.
- Maintain sitemap.xml and appropriate robots.txt configuration.
- Provide unique page titles and descriptions.
- Maintain Open Graph metadata.
- Use accurate structured data.
- Do not fabricate product information, business information, reviews, or ratings.
- Prevent private and administrative pages from being indexed where appropriate.
- Preserve compatibility with future custom domains.

## Performance Targets

Aim for:

- Lighthouse Performance: 95+
- Lighthouse Accessibility: 100 where achievable
- Lighthouse Best Practices: 100 where achievable
- Lighthouse SEO: 100 where achievable
- Largest Contentful Paint: 2.5 seconds or less
- Interaction to Next Paint: 200 milliseconds or less
- Cumulative Layout Shift: 0.1 or less
- WCAG 2.2 AA accessibility

Measure results whenever possible. Never fabricate benchmark scores or claim untested compliance.

## GitHub Rules

- Use separate development branches for substantial changes.
- Never force-push.
- Never merge into main without approval.
- Never commit credentials, environment secrets, or unnecessary dependency directories.
- Use descriptive commit messages.
- Group related changes into logical commits.
- Create pull requests for substantial completed changes.
- Preserve unrelated user modifications.
- Document any required deployment steps.

## Testing Rules

Before completing a task:

- Run available automated tests.
- Check JavaScript and TypeScript syntax.
- Check for broken links and missing assets.
- Test responsive layouts where possible.
- Verify affected functionality.
- Check for security regressions.
- Test checkout and inventory edge cases using isolated test data.
- Clearly distinguish passed tests, failed tests, and tests that could not be performed.

## Cost Restrictions

- Prefer existing infrastructure and free solutions.
- Do not introduce paid APIs, subscriptions, hosting services, or dependencies without approval.
- Do not upgrade Supabase or other service plans without approval.
- Avoid unnecessary database usage and network requests.

## Communication and Final Reports

Provide direct, actionable explanations.

After completing each task, report:

1. Problems identified.
2. Changes implemented.
3. Files modified.
4. Tests performed and results.
5. Remaining issues.
6. Required SQL migrations.
7. Required environment variables.
8. Exact terminal commands.
9. Manual configuration steps.
10. Deployment instructions.

When providing manual instructions, assume the developer uses Windows, PowerShell, and Visual Studio Code.

Provide complete replacement code when requested rather than incomplete snippets.

Do not claim that the website is production-ready or deserves a 10/10 rating unless supported by verified results.

## Development Priority

1. Security and customer data protection.
2. Payment reliability.
3. Database integrity.
4. Existing functionality.
5. Performance.
6. Accessibility.
7. Mobile responsiveness.
8. Owner usability.
9. Visual polish.
10. Additional functionality.

Always prioritize reliable implementation over unnecessary complexity.