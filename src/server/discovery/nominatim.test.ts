import assert from "node:assert/strict";
import test from "node:test";

import {
  getNominatimConfig,
  isWithinNepalCoordinateEnvelope,
  NominatimError,
  localityIdentityKey,
  parseNominatimAddress,
  parseNominatimLocality,
  reverseGeocodeNepalLocality,
} from "./nominatim";

test("Nominatim configuration stays disabled until an identifiable HTTPS service is configured", () => {
  assert.throws(() => getNominatimConfig({ NOMINATIM_ENABLED: "false" }), (error) => error instanceof NominatimError && error.code === "CONFIGURATION");
  assert.throws(() => getNominatimConfig({ NOMINATIM_ENABLED: "true", NOMINATIM_USER_AGENT: "node/1.0" }), (error) => error instanceof NominatimError && error.code === "CONFIGURATION");
  assert.throws(() => getNominatimConfig({ NOMINATIM_ENABLED: "true", NOMINATIM_USER_AGENT: "NeptrailsDiscovery/1.0", NOMINATIM_BASE_URL: "http://nominatim.openstreetmap.org/" }), (error) => error instanceof NominatimError && error.code === "CONFIGURATION");
  const config = getNominatimConfig({ NOMINATIM_ENABLED: "true", NOMINATIM_USER_AGENT: "Neptrails Discovery System/1.0 (ops@example.com)" });
  assert.equal(config.isPublicService, true);
  assert.equal(config.baseUrl.protocol, "https:");
});

test("reverse lookup extracts the Area from address components and keeps only genuine locality OSM identities", () => {
  const locality = parseNominatimLocality({
    osm_type: "relation",
    osm_id: 100,
    addresstype: "neighbourhood",
    name: "Lakeside",
    namedetails: { "name:en": "Lakeside", "name:ne": "लेकसाइड" },
    address: { country_code: "np", neighbourhood: "Lakeside", city: "Pokhara", state: "Gandaki" },
  });
  assert.deepEqual(locality, {
    osmType: "RELATION",
    osmId: "100",
    name: "Lakeside",
    nameNe: "लेकसाइड",
    localityType: "neighbourhood",
    geographicContext: "Pokhara, Gandaki",
    context: { city: "Pokhara", state: "Gandaki" },
    countryCode: "np",
  });

  const fromBuilding = parseNominatimLocality({
    osm_type: "way", osm_id: 10, addresstype: "house", name: "Example building",
    address: { country_code: "np", neighbourhood: "Lakeside", city: "Pokhara" },
  });
  assert.equal(fromBuilding?.name, "Lakeside");
  assert.equal(fromBuilding?.osmType, null);
  assert.equal(fromBuilding?.osmId, null);
  assert.equal(parseNominatimLocality({
    osm_type: "way", osm_id: 11, addresstype: "city", name: "Pokhara",
    address: { country_code: "us", city: "Pokhara" },
  }), null);
});

test("readable address fallback preserves the reference formatting without using the road as Area identity", () => {
  const response = {
    addresstype: "road",
    display_name: "Lakeside Road, Ward 6, Pokhara, Kaski, Gandaki Province, Nepal",
    address: { road: "Lakeside Road", city: "Pokhara", country_code: "np" },
  };
  assert.equal(parseNominatimLocality(response)?.name, "Pokhara");
  assert.equal(parseNominatimLocality(response)?.osmId, null);
  assert.deepEqual(parseNominatimAddress(response), {
    address: "Ward 6, Pokhara, Kaski",
    displayName: response.display_name,
  });
  assert.equal(parseNominatimAddress({ ...response, address: { country_code: "us" } }), null);


});

test("different nearby roads resolve to one Area while same-named places in different districts stay separate", () => {
  const response = { osm_type: "way", osm_id: 1, addresstype: "road", name: "Road A",
    address: { neighbourhood: "Shanti Nagar", city: "Pokhara", county: "Kaski", country_code: "np" } };
  const first = parseNominatimLocality(response)!;
  const second = parseNominatimLocality({ ...response, osm_id: 2, name: "Road B" })!;
  const elsewhere = parseNominatimLocality({ ...response, address: { ...response.address, city: "Kathmandu", county: "Kathmandu" } })!;
  assert.equal(first.name, "Shanti Nagar");
  assert.equal(localityIdentityKey(first), localityIdentityKey(second));
  assert.notEqual(localityIdentityKey(first), localityIdentityKey(elsewhere));
});

test("Area lookup falls back to wider administrative names or readable returned address", () => {
  assert.equal(parseNominatimLocality({ address: { county: "Kaski", country_code: "np" } })?.name, "Kaski");
  assert.equal(parseNominatimLocality({ display_name: "Trail, Remote place, District, 12345, Nepal", address: { country_code: "np" } })?.name, "Remote place, District");
  assert.equal(parseNominatimLocality({ display_name: "Nepal", address: { country: "Nepal", country_code: "np" } }), null);
});

test("reverse lookup sends a bounded, identifiable request and never requests coordinates outside Nepal", async () => {
  const config = getNominatimConfig({
    NOMINATIM_ENABLED: "true",
    NOMINATIM_USER_AGENT: "Neptrails Discovery System/1.0 (ops@example.com)",
    NOMINATIM_CONTACT_EMAIL: "ops@example.com",
  });
  assert.equal(isWithinNepalCoordinateEnvelope({ latitude: 27.7, longitude: 85.3 }), true);
  assert.equal(isWithinNepalCoordinateEnvelope({ latitude: 40, longitude: -70 }), false);

  let requestUrl = "";
  let requestAgent = "";
  const result = await reverseGeocodeNepalLocality(config, { latitude: 27.717234, longitude: 85.324123 }, async (input, init) => {
    requestUrl = String(input);
    requestAgent = new Headers(init?.headers).get("User-Agent") ?? "";
    return Response.json({
      osm_type: "node", osm_id: 123,
      addresstype: "neighbourhood", name: "Lakeside",
      address: { country_code: "np", neighbourhood: "Lakeside", city: "Pokhara" },
    });
  });
  assert.equal(requestAgent, "Neptrails Discovery System/1.0 (ops@example.com)");
  assert.match(requestUrl, /format=jsonv2/);
  assert.match(requestUrl, /zoom=18/);
  assert.match(requestUrl, /accept-language=en%2Cne/);
  assert.match(requestUrl, /email=ops%40example.com/);
  assert.equal(result?.osmId, "123");

  let called = false;
  const outside = await reverseGeocodeNepalLocality(config, { latitude: 40, longitude: -70 }, async () => {
    called = true;
    return Response.json({});
  });
  assert.equal(outside, null);
  assert.equal(called, false);
});
