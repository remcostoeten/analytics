import type { builtInDimensions } from "@spoar/contract";

import type { Dimension } from "../define";
import { actionDimension } from "./action";
import { botReasonDimension } from "./bot-reason";
import { browserDimension } from "./browser";
import { browserVersionDimension } from "./browser-version";
import { channelDimension } from "./channel";
import { cityDimension } from "./city";
import { connectionDimension } from "./connection";
import { continentDimension } from "./continent";
import { countryDimension } from "./country";
import { daysSincePreviousVisitDimension } from "./days-since-previous-visit";
import { deviceDimension } from "./device";
import { entryPageDimension } from "./entry-page";
import { eventDimension } from "./event";
import { exitPageDimension } from "./exit-page";
import { hostDimension } from "./host";
import { languageDimension } from "./language";
import { osDimension } from "./os";
import { osVersionDimension } from "./os-version";
import { pageDimension } from "./page";
import { projectDimension } from "./project";
import { referrerDimension } from "./referrer";
import { referrerDomainDimension } from "./referrer-domain";
import { regionDimension } from "./region";
import { issueDimension } from "./issue";
import { releaseDimension } from "./release";
import { routeDimension } from "./route";
import { screenDimension } from "./screen";
import { timezoneDimension } from "./timezone";
import { utmCampaignDimension } from "./utm-campaign";
import { utmContentDimension } from "./utm-content";
import { utmMediumDimension } from "./utm-medium";
import { utmSourceDimension } from "./utm-source";
import { utmTermDimension } from "./utm-term";
import { viewportDimension } from "./viewport";
import { visitNumberDimension } from "./visit-number";
import { visitorTypeDimension } from "./visitor-type";
import { groupDimension, propDimension, traitDimension } from "./keyed";

type BuiltInDimension = (typeof builtInDimensions)[number];

const builtIns = {
  host: hostDimension,
  page: pageDimension,
  route: routeDimension,
  entry_page: entryPageDimension,
  exit_page: exitPageDimension,
  referrer: referrerDimension,
  referrer_domain: referrerDomainDimension,
  channel: channelDimension,
  utm_source: utmSourceDimension,
  utm_medium: utmMediumDimension,
  utm_campaign: utmCampaignDimension,
  utm_term: utmTermDimension,
  utm_content: utmContentDimension,
  country: countryDimension,
  region: regionDimension,
  city: cityDimension,
  continent: continentDimension,
  timezone: timezoneDimension,
  device: deviceDimension,
  browser: browserDimension,
  browser_version: browserVersionDimension,
  os: osDimension,
  os_version: osVersionDimension,
  screen: screenDimension,
  viewport: viewportDimension,
  language: languageDimension,
  connection: connectionDimension,
  visitor_type: visitorTypeDimension,
  visit_number: visitNumberDimension,
  days_since_previous_visit: daysSincePreviousVisitDimension,
  action: actionDimension,
  event: eventDimension,
  bot_reason: botReasonDimension,
  release: releaseDimension,
  issue: issueDimension,
  project: projectDimension,
} satisfies { [Name in BuiltInDimension]: Dimension & { name: Name } };

export const defaultDimensions: Dimension[] = Object.values(builtIns);

const byName = new Map(defaultDimensions.map((dimension) => [dimension.name, dimension]));

/**
 * @name findDimension
 * @description Looks a dimension up by the name a route received: a registered one, `prop:<key>`,
 * `trait:<key>` or `group:<type>`. Returns null for anything else.
 *
 * @example
 * findDimension("prop:plan");
 */
export function findDimension(name: string): Dimension | null {
  if (name.startsWith("prop:")) return propDimension(name.slice(5));
  if (name.startsWith("trait:")) return traitDimension(name.slice(6));
  if (name.startsWith("group:")) return groupDimension(name.slice(6));
  return byName.get(name) ?? null;
}

export { groupDimension, propDimension, traitDimension };
