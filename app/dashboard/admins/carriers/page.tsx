import React from "react";
import { getCurrentUserSession } from "@/app/actions/auth";
import styles from "../../styles/dashboard.module.css";
import CarriersClient from "./CarriersClient";

export const dynamic = "force-dynamic";

export default async function CarriersPage() {
  const session = await getCurrentUserSession();

  if (!session || !session.id) {
    return (
      <div className={styles.container}>
        <p>Access Denied: Please log in.</p>
      </div>
    );
  }
  if (session.role !== "origin_admin" && session.role !== "super_admin") {
    return (
      <div className={styles.container}>
        <p>Access Unauthorized: contracted carriers are managed by origin admins.</p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <CarriersClient />
    </div>
  );
}
