import React from "react";
import { getCurrentUserSession } from "@/app/actions/auth";
import styles from "../styles/dashboard.module.css";
import { getZones } from "@/app/actions/zones";
import {
  getCompanyHub,
  getTaxSettings,
  getDiscountSettings,
  getServiceSplit,
  getCommercialSettings,
  getCarrierSettings,
  getDropoffFacilitiesForAdmin,
} from "@/app/actions/settings";
import { listDiscountCodes } from "@/app/actions/discount-codes";
import { listActivityTokens } from "@/app/actions/activity-tokens";
import { listMailboxes } from "@/app/actions/mailboxes";
import ZonesManager from "./ZonesManager";
import WidgetTokenManager from "./WidgetTokenManager";
import MailboxesManager from "./MailboxesManager";
import HubManager from "./HubManager";
import TaxManager from "./TaxManager";
import CommercialManager from "./CommercialManager";
import DiscountManager from "./DiscountManager";
import DiscountCodesManager from "./DiscountCodesManager";
import ServiceSplitManager from "./ServiceSplitManager";
import CarrierManager from "./CarrierManager";
import DropoffFacilitiesManager from "./DropoffFacilitiesManager";

export default async function SettingsPage() {
  const session = await getCurrentUserSession();

  if (!session || !session.id) {
    return (
      <div className={styles.container}>
        <p>Access Denied: Please log in.</p>
      </div>
    );
  }

  // Zone management is a super-admin capability. Enforced here in addition to
  // the server actions, so the page never leaks zone data to a lower role.
  if (session.role !== "super_admin") {
    return (
      <div className={styles.container}>
        <p>Access Unauthorized: Settings are restricted to super admins.</p>
      </div>
    );
  }

  const [zones, hub, tax, discount, split, commercial, discountCodes, carrier, facilities, mailboxes, widgetTokens] =
    await Promise.all([
      getZones(),
      getCompanyHub(),
      getTaxSettings(),
      getDiscountSettings(),
      getServiceSplit(),
      getCommercialSettings(),
      listDiscountCodes(),
      getCarrierSettings(),
      getDropoffFacilitiesForAdmin(),
      listMailboxes(),
      listActivityTokens(),
    ]);

  return (
    <div className={`${styles.container} settings-page`}>
      <HubManager initialHub={hub} />
      <TaxManager initialTax={tax} />
      <CommercialManager initialCommercial={commercial} />
      <CarrierManager initialCarrier={carrier} />
      <DropoffFacilitiesManager initialFacilities={facilities} />
      <ServiceSplitManager initialSplit={split} />
      <DiscountManager initialDiscount={discount} />
      <DiscountCodesManager initialCodes={discountCodes} />
      <MailboxesManager initialMailboxes={mailboxes} />
      <ZonesManager initialZones={zones} />
      <WidgetTokenManager initialTokens={widgetTokens} />
    </div>
  );
}
