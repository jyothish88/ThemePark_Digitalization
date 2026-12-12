> **Note:** The project is a reference but you are free to mould and make changes to requirements as you see fit to gain maximum points, you have max flexibility, the project is a reference point for you to start.

**DOMAIN: THEME PARKS** | **Project Brief #05 of 30**

# Theme Park Live Ride Queue, Virtual Pass & Food Pickup App
*Agentic AI & Skills HACKATHON — MNCs looking for Brilliant Minds*

---

## 1. Business Scenario & Problem Statement

Families visiting a theme park spend hours standing in hot queues for popular roller coasters and crowded lunch counters, often missing parades or ride closures. Build a Web and Mobile park companion that shows live ride wait times, lets visitors book free virtual return slots for major rides, and schedules mobile food pickups nearby.

## 2. Core Product Workflows

* **Live Wait Times & Virtual Queue Slots:** Displays real-time wait minutes for every ride and lets families reserve a return time window instead of standing in line.
* **Family Height & Ride Filter:** Filters attractions automatically based on children's heights and alerts guests if a ride temporarily pauses for rain.
* **Skip-the-Line Park Lunch Ordering:** Lets visitors order meals from nearby park cafes and notifies them the moment their tray is ready at the pickup window.

## 3. Technical Architecture Mapping

| Layer / Requirement | Suggested Implementation |
| :--- | :--- |
| **Cross-Platform & MFE** | Unified Web/iOS/Android app with *Park Map & Wait MFE*, *Virtual Pass MFE*, and *Park Dining MFE* served by a BFF. |
| **Caching & Polyglot DBs** | Fast cache for live ride wait times and open virtual-pass slots; Relational DB for park tickets, pass reservations, and food orders; NoSQL DB for crowd footfall counts and ride status history. |
| **Event Streaming & CDC** | Event streaming + CDC on ride closures and virtual-pass calls to push instant alerts when a family's boarding window opens. |
| **Security & Monitoring** | Security scans and rate limiting to prevent ticket bots, plus live dashboards monitoring morning park-opening traffic spikes. |

---

> **Legacy System Integration (PPT Diagram):** Show how your app validates entry wristbands and tickets against an on-premise park turnstile server running older Java APIs.