# Analytics IDs

Nothing loads until the two IDs in `site.js` are filled in. That block is the only place to paste them:

```js
window.S2_ANALYTICS = window.S2_ANALYTICS || {
  ga4MeasurementId: '', // paste the GA4 id, such as G-XXXXXXXX
  metaPixelId: ''       // paste the numeric Meta pixel id
};
```

Leave a value as an empty string and that tag does not load.

When an ID is present, `site.js` loads GA4 and/or the Meta pixel. A successful form submit sends `generate_lead` with the form name and page. A tap on a `tel:` link sends `phone_click`. A tap on an `sms:` link sends `sms_click`.

The Google review link is the same file:

```js
window.S2_REVIEWS = window.S2_REVIEWS || {
  googleReviewUrl: '' // paste the Google review URL; the homepage link stays hidden until this is set
};
```
