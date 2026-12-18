create or replace function public.record_submission_payment(
  p_submission_id uuid,
  p_reference_id text,
  p_app_id text,
  p_payment_date date,
  p_method text,
  p_or_reference text,
  p_amount numeric,
  p_receipt_path text,
  p_receipt_url text,
  p_confirmed_by text,
  p_notes text,
  p_net_total numeric,
  p_original_schedule jsonb,
  p_revised_schedule jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  locked_submission public.submissions%rowtype;
  inserted_payment public.submission_payments%rowtype;
  latest_version public.submission_schedule_versions%rowtype;
  original_exists boolean;
  next_version integer;
  paid_before numeric;
  paid_after numeric;
  schedule_value jsonb;
  audit_line text;
  result_versions jsonb;
begin
  if p_submission_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'Invalid payment request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_submission_id::text, 0));
  select * into locked_submission from public.submissions where id = p_submission_id for update;
  if not found then raise exception 'Submission not found'; end if;

  select coalesce(sum(amount), 0) into paid_before
  from public.submission_payments where submission_id = p_submission_id;
  select exists(select 1 from public.submission_schedule_versions where submission_id = p_submission_id and version_number = 1)
  into original_exists;
  select * into latest_version from public.submission_schedule_versions
  where submission_id = p_submission_id order by version_number desc limit 1;

  insert into public.submission_payments (
    submission_id, reference_id, app_id, payment_date, method, or_reference,
    amount, receipt_path, receipt_url, confirmed_by, confirmed_at, notes
  ) values (
    p_submission_id, p_reference_id, p_app_id, p_payment_date, p_method, p_or_reference,
    p_amount, p_receipt_path, p_receipt_url, p_confirmed_by, now(), p_notes
  ) returning * into inserted_payment;

  if not original_exists and p_original_schedule is not null then
    insert into public.submission_schedule_versions (
      submission_id, reference_id, version_number, version_label, reason,
      net_total, total_paid, balance_due, schedule_snapshot, confirmed_by
    ) values (
      p_submission_id, p_reference_id, 1, 'v1 — Original Enrollment Schedule',
      'Initial student enrollment schedule', p_net_total, 0, p_net_total,
      p_original_schedule, p_confirmed_by
    );
  end if;

  select coalesce(max(version_number), 0) + 1 into next_version
  from public.submission_schedule_versions where submission_id = p_submission_id;
  schedule_value := coalesce(p_revised_schedule, latest_version.schedule_snapshot, p_original_schedule, '[]'::jsonb);
  paid_after := round((paid_before + p_amount)::numeric, 2);

  insert into public.submission_schedule_versions (
    submission_id, reference_id, version_number, version_label, reason,
    net_total, total_paid, balance_due, schedule_snapshot, confirmed_by
  ) values (
    p_submission_id, p_reference_id, next_version,
    'v' || next_version || ' — Revised After ₱' || to_char(p_amount, 'FM999,999,990.00') || ' Payment',
    coalesce(nullif(p_notes, ''), 'Payment recorded (Ref: ' || p_or_reference || ')'),
    p_net_total, paid_after, greatest(0, p_net_total - paid_after), schedule_value, p_confirmed_by
  );

  audit_line := '[' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || '] PERMANENT PAYMENT: ₱' ||
    to_char(p_amount, 'FM999,999,990.00') || ' via ' || p_method || ' (Ref: ' || p_or_reference ||
    ') — Confirmed by ' || p_confirmed_by || case when p_receipt_url is not null then ' [Deposit Slip Attached]' else '' end;
  update public.submissions set registrar_notes = concat_ws(E'\n', nullif(btrim(locked_submission.registrar_notes), ''), audit_line)
  where id = p_submission_id;

  select coalesce(jsonb_agg(to_jsonb(v) order by v.version_number), '[]'::jsonb)
  into result_versions from public.submission_schedule_versions v where v.submission_id = p_submission_id;
  return jsonb_build_object(
    'payment', to_jsonb(inserted_payment),
    'scheduleVersions', result_versions,
    'latestSchedule', result_versions -> (jsonb_array_length(result_versions) - 1)
  );
end;
$$;

revoke all on function public.record_submission_payment(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.record_submission_payment(uuid,text,text,date,text,text,numeric,text,text,text,text,numeric,jsonb,jsonb) to service_role;
