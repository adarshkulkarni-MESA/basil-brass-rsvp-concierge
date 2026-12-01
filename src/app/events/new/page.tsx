"use client";
import { EventBanner } from "@/components/EventBanner";
import { UploadFlow } from "@/components/UploadFlow";

export default function NewEvent() {
  return (
    <main className="page page-narrow">
      <EventBanner id="new-event" name="Garden offsite" status="draft" fill={0} tall>
        <p className="eyebrow">New event</p>
        <h1 style={{ margin: 0 }}>Share your guest list</h1>
      </EventBanner>
      <p className="lead">We'll check every line and show you exactly what happens next. Nothing is sent until you say so.</p>
      <UploadFlow />
    </main>
  );
}
