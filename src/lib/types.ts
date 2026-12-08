export type TicketGroup = "competitive" | "non_competitive";

export interface TicketCategory {
  id: string;
  event_id: string;
  group: TicketGroup;
  name: string;
  description: string | null;
  price_inr: number;
  min_age: number | null;
  max_age: number | null;
  capacity: number | null;
  sold_count: number;
  requires_kyc: boolean;
  is_active: boolean;
  hidden_from_picker: boolean;
  sort_order: number;
  bib_prefix: string | null;
  bib_fixed_label: string | null;
  /** Open on the public registration form (0052). false = "Not available" there only. */
  public_open: boolean;
  public_open_changed_by: string | null;
  public_open_changed_at: string | null;
}

export interface Addon {
  id: string;
  event_id: string;
  name: string;
  description: string | null;
  price_inr: number;
  capacity: number | null;
  sold_count: number;
  is_active: boolean;
  sort_order: number;
}

export interface EventRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  venue: string | null;
  event_date: string;
  starts_at_text: string | null;
  is_active: boolean;
}
