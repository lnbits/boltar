#![cfg_attr(not(test), no_std)]

#[cfg(not(test))]
use core::panic::PanicInfo;

#[cfg(not(test))]
#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

#[link(wasm_import_module = "host")]
extern "C" {
    fn db_get(key_ptr: *const u8, key_len: i32, out_ptr: *mut u8, out_len: i32) -> i32;
    fn db_set(key_ptr: *const u8, key_len: i32, val_ptr: *const u8, val_len: i32) -> i32;
    fn db_secret_get(key_ptr: *const u8, key_len: i32, out_ptr: *mut u8, out_len: i32) -> i32;
    fn http_request(
        method_ptr: *const u8,
        method_len: i32,
        path_ptr: *const u8,
        path_len: i32,
        body_ptr: *const u8,
        body_len: i32,
        key_ptr: *const u8,
        key_len: i32,
        out_ptr: *mut u8,
        out_len: i32,
    ) -> i32;
}

const KEY_PUBLIC_REQUEST: &[u8] = b"public_request";
const KEY_PUBLIC_RESPONSE: &[u8] = b"public_response";
const KEY_PUBLIC_READINGS: &[u8] = b"public_readings";
const KEY_ID_COUNTER: &[u8] = b"id_counter";
const KEY_PRICE_ONE: &[u8] = b"price_one";
const KEY_PRICE_THREE: &[u8] = b"price_three";
const KEY_PRICE_CELTIC: &[u8] = b"price_celtic";
const KEY_WALLET_INKEY: &[u8] = b"wallet_inkey";
const KEY_REVERSED: &[u8] = b"reversed_enabled";
const PREFIX_READING_PAID: &[u8] = b"reading_paid:";

const HTTP_METHOD: &[u8] = b"POST";
const HTTP_PATH: &[u8] = b"/api/v1/payments";

const ERR_INVALID: &[u8] = b"{\"error\":\"Invalid reading request\"}";
const ERR_UNPAID: &[u8] = b"{\"error\":\"Payment not confirmed\"}";
const ERR_CONFIG: &[u8] = b"{\"error\":\"Boltar is not configured\"}";
const ID_PREFIX: &[u8] = b"{\"id\":\"bt_";
const ID_SUFFIX: &[u8] = b"\"}";

#[no_mangle]
pub extern "C" fn public_create_invoice(request_id: i32) -> i32 {
    let (raw, raw_len) = read_public_request(request_id, 128);
    let parsed = parse_invoice_request(&raw, raw_len);
    if !parsed.valid {
        write_response(request_id, ERR_INVALID);
        return 0;
    }

    let price_key = price_key(parsed.spread);
    let (amount, amount_len) = read_key(price_key, 32);
    let (inkey, inkey_len) = read_secret(KEY_WALLET_INKEY, 128);
    if amount_len <= 0 || inkey_len <= 0 {
        write_response(request_id, ERR_CONFIG);
        return 0;
    }

    let (body, body_len) = build_invoice_body(&amount, amount_len, parsed.spread);
    let mut response = [0u8; 4096];
    let resp_len = unsafe {
        http_request(
            HTTP_METHOD.as_ptr(),
            HTTP_METHOD.len() as i32,
            HTTP_PATH.as_ptr(),
            HTTP_PATH.len() as i32,
            body.as_ptr(),
            body_len,
            inkey.as_ptr(),
            inkey_len,
            response.as_mut_ptr(),
            response.len() as i32,
        )
    };
    let len = clamp_len(resp_len, response.len());
    write_response(request_id, &response[..len]);
    0
}

#[no_mangle]
pub extern "C" fn public_draw_reading(request_id: i32) -> i32 {
    let (raw, raw_len) = read_public_request(request_id, 256);
    let parsed = parse_draw_request(&raw, raw_len);
    if !parsed.valid {
        write_response(request_id, ERR_INVALID);
        return 0;
    }

    let (paid_key, paid_key_len) =
        build_prefixed_key(PREFIX_READING_PAID, &parsed.client_id, parsed.client_len);
    let (paid_payload, paid_len) = read_key_slice(&paid_key, paid_key_len, 4096);
    if paid_len <= 0 || !contains(&paid_payload, paid_len, &parsed.payment_hash, parsed.hash_len) {
        write_response(request_id, ERR_UNPAID);
        return 0;
    }

    let (reversed_buf, reversed_len) = read_key(KEY_REVERSED, 8);
    let reversed_enabled = starts_with(&reversed_buf, reversed_len, b"true");
    let (record, record_len) = build_reading_record(
        parsed.spread,
        &parsed.payment_hash,
        parsed.hash_len,
        reversed_enabled,
    );

    append_public_reading(&record, record_len);
    write_response(request_id, &record[..record_len as usize]);
    0
}

#[no_mangle]
pub extern "C" fn generate_id(request_id: i32) -> i32 {
    let (counter_buf, counter_len) = read_key(KEY_ID_COUNTER, 32);
    let mut counter = parse_u64(&counter_buf, counter_len);
    counter = counter.wrapping_add(1);
    write_counter(counter);

    let (resp, resp_len) = build_id_response(counter);
    write_response(request_id, &resp[..resp_len as usize]);
    0
}

#[no_mangle]
pub extern "C" fn noop() -> i32 {
    0
}

struct InvoiceRequest {
    valid: bool,
    spread: u8,
}

struct DrawRequest {
    valid: bool,
    spread: u8,
    client_id: [u8; 96],
    client_len: i32,
    payment_hash: [u8; 128],
    hash_len: i32,
}

fn parse_invoice_request(raw: &[u8; 256], len: i32) -> InvoiceRequest {
    let first = split_first(raw, len, b'|');
    if first.0 <= 0 || first.1 <= 0 {
        return InvoiceRequest { valid: false, spread: 0 };
    }
    let spread = parse_spread(raw, first.0);
    InvoiceRequest { valid: spread > 0, spread }
}

fn parse_draw_request(raw: &[u8; 256], len: i32) -> DrawRequest {
    let mut out = DrawRequest {
        valid: false,
        spread: 0,
        client_id: [0u8; 96],
        client_len: 0,
        payment_hash: [0u8; 128],
        hash_len: 0,
    };
    let first = split_first(raw, len, b'|');
    if first.0 <= 0 || first.1 <= 0 {
        return out;
    }
    let spread = parse_spread(raw, first.0);
    if spread == 0 {
        return out;
    }
    let rest_start = (first.0 + 1) as usize;
    let rest_len = len - first.0 - 1;
    let second = split_first_from(raw, rest_start, rest_len, b'|');
    if second.0 <= 0 || second.1 <= 0 {
        return out;
    }
    out.client_len = copy_slice(raw, rest_start, second.0, &mut out.client_id);
    let hash_start = rest_start + second.0 as usize + 1;
    out.hash_len = copy_slice(raw, hash_start, second.1, &mut out.payment_hash);
    out.spread = spread;
    out.valid = out.client_len > 0 && out.hash_len > 0;
    out
}

fn parse_spread(raw: &[u8; 256], len: i32) -> u8 {
    if eq_slice(raw, len, b"one") {
        return 1;
    }
    if eq_slice(raw, len, b"three") {
        return 3;
    }
    if eq_slice(raw, len, b"celtic") {
        return 10;
    }
    0
}

fn price_key(spread: u8) -> &'static [u8] {
    if spread == 1 {
        KEY_PRICE_ONE
    } else if spread == 3 {
        KEY_PRICE_THREE
    } else {
        KEY_PRICE_CELTIC
    }
}

fn build_invoice_body(amount: &[u8; 4096], amount_len: i32, spread: u8) -> ([u8; 768], i32) {
    let mut body = [0u8; 768];
    let mut len = 0usize;
    len += write_bytes(&mut body[len..], b"{\"out\":false,\"amount\":");
    len += write_bytes(&mut body[len..], &amount[..amount_len.max(0) as usize]);
    len += write_bytes(&mut body[len..], b",\"unit\":\"sat\",\"memo\":\"Boltar ");
    len += write_bytes(&mut body[len..], spread_name(spread));
    len += write_bytes(&mut body[len..], b" tarot reading\",\"extra\":{\"tag\":\"boltar\"}}");
    (body, len as i32)
}

fn build_reading_record(
    spread: u8,
    payment_hash: &[u8; 128],
    hash_len: i32,
    reversed_enabled: bool,
) -> ([u8; 2048], i32) {
    let mut out = [0u8; 2048];
    let mut len = 0usize;
    let mut rng = seed_from(payment_hash, hash_len);
    let count = spread as usize;
    let mut selected = [255u8; 10];

    len += write_bytes(&mut out[len..], b"{\"id\":\"");
    len += write_bytes(&mut out[len..], &payment_hash[..hash_len.max(0) as usize]);
    len += write_bytes(&mut out[len..], b"\",\"payment_hash\":\"");
    len += write_bytes(&mut out[len..], &payment_hash[..hash_len.max(0) as usize]);
    len += write_bytes(&mut out[len..], b"\",\"spread\":\"");
    len += write_bytes(&mut out[len..], spread_slug(spread));
    len += write_bytes(&mut out[len..], b"\",\"paid\":true,\"cards\":[");

    let mut i = 0usize;
    while i < count {
        let card = next_unique_card(&mut rng, &mut selected, i);
        selected[i] = card;
        let reversed = reversed_enabled && ((next_u32(&mut rng) & 1) == 1);
        if i > 0 {
            len += write_bytes(&mut out[len..], b",");
        }
        len += write_bytes(&mut out[len..], b"{\"index\":");
        len += write_u64(&mut out[len..], card as u64);
        len += write_bytes(&mut out[len..], b",\"reversed\":");
        len += write_bytes(&mut out[len..], if reversed { b"true" } else { b"false" });
        len += write_bytes(&mut out[len..], b",\"position\":\"");
        len += write_bytes(&mut out[len..], position_name(spread, i));
        len += write_bytes(&mut out[len..], b"\"}");
        i += 1;
    }
    len += write_bytes(&mut out[len..], b"]}");
    (out, len as i32)
}

fn append_public_reading(record: &[u8; 2048], record_len: i32) {
    let (existing, existing_len) = read_public_readings();
    let mut updated = [0u8; 30720];
    let mut len = 0usize;
    if existing_len <= 2 {
        len += write_bytes(&mut updated[len..], b"[");
        len += write_bytes(&mut updated[len..], &record[..record_len.max(0) as usize]);
        len += write_bytes(&mut updated[len..], b"]");
    } else {
        let old_len = existing_len as usize;
        len += write_bytes(&mut updated[len..], &existing[..old_len.saturating_sub(1)]);
        len += write_bytes(&mut updated[len..], b",");
        len += write_bytes(&mut updated[len..], &record[..record_len.max(0) as usize]);
        len += write_bytes(&mut updated[len..], b"]");
    }
    unsafe {
        db_set(
            KEY_PUBLIC_READINGS.as_ptr(),
            KEY_PUBLIC_READINGS.len() as i32,
            updated.as_ptr(),
            len as i32,
        );
    }
}

fn read_public_readings() -> ([u8; 28672], i32) {
    let mut out = [0u8; 28672];
    let len = unsafe {
        db_get(
            KEY_PUBLIC_READINGS.as_ptr(),
            KEY_PUBLIC_READINGS.len() as i32,
            out.as_mut_ptr(),
            out.len() as i32,
        )
    };
    (out, len)
}

fn read_public_request(request_id: i32, out_len: usize) -> ([u8; 256], i32) {
    let mut key = [0u8; 64];
    let key_len = write_request_key(&mut key, KEY_PUBLIC_REQUEST, request_id);
    let mut buf = [0u8; 256];
    let len = unsafe {
        db_get(key.as_ptr(), key_len as i32, buf.as_mut_ptr(), out_len as i32)
    };
    (buf, len)
}

fn write_response(request_id: i32, value: &[u8]) {
    let mut key = [0u8; 64];
    let key_len = write_request_key(&mut key, KEY_PUBLIC_RESPONSE, request_id);
    unsafe {
        db_set(
            key.as_ptr(),
            key_len as i32,
            value.as_ptr(),
            value.len() as i32,
        );
    }
}

fn read_key(key: &[u8], out_len: usize) -> ([u8; 4096], i32) {
    read_key_slice(key, key.len() as i32, out_len)
}

fn read_key_slice(key: &[u8], key_len: i32, out_len: usize) -> ([u8; 4096], i32) {
    let mut out = [0u8; 4096];
    let len = unsafe {
        db_get(
            key.as_ptr(),
            key_len,
            out.as_mut_ptr(),
            core::cmp::min(out_len, out.len()) as i32,
        )
    };
    (out, len)
}

fn read_secret(key: &[u8], out_len: usize) -> ([u8; 256], i32) {
    let mut out = [0u8; 256];
    let len = unsafe {
        db_secret_get(
            key.as_ptr(),
            key.len() as i32,
            out.as_mut_ptr(),
            core::cmp::min(out_len, out.len()) as i32,
        )
    };
    (out, len)
}

fn build_prefixed_key(prefix: &[u8], suffix: &[u8; 96], suffix_len: i32) -> ([u8; 160], i32) {
    let mut out = [0u8; 160];
    let mut len = 0usize;
    len += write_bytes(&mut out[len..], prefix);
    len += write_bytes(&mut out[len..], &suffix[..suffix_len.max(0) as usize]);
    (out, len as i32)
}

fn write_request_key(out: &mut [u8], prefix: &[u8], request_id: i32) -> usize {
    let mut len = 0usize;
    len += write_bytes(&mut out[len..], prefix);
    len += write_bytes(&mut out[len..], b":");
    len += write_i32(&mut out[len..], request_id);
    len
}

fn write_counter(counter: u64) {
    let mut buf = [0u8; 32];
    let len = write_u64(&mut buf, counter);
    unsafe {
        db_set(
            KEY_ID_COUNTER.as_ptr(),
            KEY_ID_COUNTER.len() as i32,
            buf.as_ptr(),
            len as i32,
        );
    }
}

fn build_id_response(counter: u64) -> ([u8; 64], i32) {
    let mut buf = [0u8; 64];
    let mut len = 0usize;
    len += write_bytes(&mut buf[len..], ID_PREFIX);
    len += write_u64(&mut buf[len..], counter);
    len += write_bytes(&mut buf[len..], ID_SUFFIX);
    (buf, len as i32)
}

fn next_unique_card(rng: &mut u64, selected: &mut [u8; 10], used: usize) -> u8 {
    loop {
        let candidate = (next_u32(rng) % 78) as u8;
        let mut seen = false;
        let mut i = 0usize;
        while i < used {
            if selected[i] == candidate {
                seen = true;
                break;
            }
            i += 1;
        }
        if !seen {
            return candidate;
        }
    }
}

fn seed_from(bytes: &[u8; 128], len: i32) -> u64 {
    let mut hash = 1469598103934665603u64;
    let mut i = 0usize;
    while i < len as usize && i < bytes.len() {
        hash ^= bytes[i] as u64;
        hash = hash.wrapping_mul(1099511628211u64);
        i += 1;
    }
    if hash == 0 { 1 } else { hash }
}

fn next_u32(state: &mut u64) -> u32 {
    let mut x = *state;
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    *state = x;
    (x >> 32) as u32
}

fn split_first(raw: &[u8; 256], len: i32, delimiter: u8) -> (i32, i32) {
    split_first_from(raw, 0, len, delimiter)
}

fn split_first_from(raw: &[u8; 256], start: usize, len: i32, delimiter: u8) -> (i32, i32) {
    let mut i = 0usize;
    while i < len as usize && start + i < raw.len() {
        if raw[start + i] == delimiter {
            return (i as i32, len - i as i32 - 1);
        }
        i += 1;
    }
    (len, 0)
}

fn copy_slice(source: &[u8; 256], start: usize, len: i32, target: &mut [u8]) -> i32 {
    let mut i = 0usize;
    while i < len as usize && start + i < source.len() && i < target.len() {
        target[i] = source[start + i];
        i += 1;
    }
    i as i32
}

fn contains(haystack: &[u8; 4096], hay_len: i32, needle: &[u8; 128], needle_len: i32) -> bool {
    if needle_len <= 0 || hay_len < needle_len {
        return false;
    }
    let max = hay_len as usize - needle_len as usize;
    let mut i = 0usize;
    while i <= max {
        let mut j = 0usize;
        let mut ok = true;
        while j < needle_len as usize {
            if haystack[i + j] != needle[j] {
                ok = false;
                break;
            }
            j += 1;
        }
        if ok {
            return true;
        }
        i += 1;
    }
    false
}

fn starts_with(buf: &[u8; 4096], len: i32, prefix: &[u8]) -> bool {
    if len < prefix.len() as i32 {
        return false;
    }
    let mut i = 0usize;
    while i < prefix.len() {
        if buf[i] != prefix[i] {
            return false;
        }
        i += 1;
    }
    true
}

fn eq_slice(raw: &[u8; 256], len: i32, expected: &[u8]) -> bool {
    if len != expected.len() as i32 {
        return false;
    }
    let mut i = 0usize;
    while i < expected.len() {
        if raw[i] != expected[i] {
            return false;
        }
        i += 1;
    }
    true
}

fn write_bytes(out: &mut [u8], bytes: &[u8]) -> usize {
    let mut i = 0usize;
    while i < bytes.len() && i < out.len() {
        out[i] = bytes[i];
        i += 1;
    }
    i
}

fn write_i32(out: &mut [u8], value: i32) -> usize {
    if value <= 0 {
        return write_bytes(out, b"0");
    }
    write_u64(out, value as u64)
}

fn write_u64(out: &mut [u8], mut value: u64) -> usize {
    if out.is_empty() {
        return 0;
    }
    if value == 0 {
        out[0] = b'0';
        return 1;
    }
    let mut tmp = [0u8; 20];
    let mut len = 0usize;
    while value > 0 && len < tmp.len() {
        tmp[len] = b'0' + (value % 10) as u8;
        value /= 10;
        len += 1;
    }
    let mut i = 0usize;
    while i < len && i < out.len() {
        out[i] = tmp[len - 1 - i];
        i += 1;
    }
    i
}

fn parse_u64(buf: &[u8; 4096], len: i32) -> u64 {
    let mut n = 0u64;
    let mut i = 0usize;
    while i < len as usize && i < buf.len() {
        let b = buf[i];
        if !(b'0'..=b'9').contains(&b) {
            break;
        }
        n = n.saturating_mul(10).saturating_add((b - b'0') as u64);
        i += 1;
    }
    n
}

fn clamp_len(len: i32, max: usize) -> usize {
    if len <= 0 {
        0
    } else {
        core::cmp::min(len as usize, max)
    }
}

fn spread_slug(spread: u8) -> &'static [u8] {
    if spread == 1 {
        b"one"
    } else if spread == 3 {
        b"three"
    } else {
        b"celtic"
    }
}

fn spread_name(spread: u8) -> &'static [u8] {
    if spread == 1 {
        b"one-card"
    } else if spread == 3 {
        b"three-card"
    } else {
        b"Celtic cross"
    }
}

fn position_name(spread: u8, index: usize) -> &'static [u8] {
    if spread == 1 {
        return b"Guidance";
    }
    if spread == 3 {
        if index == 0 {
            return b"Past";
        }
        if index == 1 {
            return b"Present";
        }
        return b"Future";
    }
    match index {
        0 => b"Present",
        1 => b"Challenge",
        2 => b"Foundation",
        3 => b"Past",
        4 => b"Goal",
        5 => b"Near Future",
        6 => b"Self",
        7 => b"Environment",
        8 => b"Hopes",
        _ => b"Outcome",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str;

    fn request_buf(value: &str) -> ([u8; 256], i32) {
        let mut buf = [0u8; 256];
        let bytes = value.as_bytes();
        buf[..bytes.len()].copy_from_slice(bytes);
        (buf, bytes.len() as i32)
    }

    fn hash_buf(value: &str) -> ([u8; 128], i32) {
        let mut buf = [0u8; 128];
        let bytes = value.as_bytes();
        buf[..bytes.len()].copy_from_slice(bytes);
        (buf, bytes.len() as i32)
    }

    #[test]
    fn parses_invoice_request_spreads() {
        let (raw, len) = request_buf("one|client-1");
        let parsed = parse_invoice_request(&raw, len);
        assert!(parsed.valid);
        assert_eq!(parsed.spread, 1);

        let (raw, len) = request_buf("three|client-1");
        let parsed = parse_invoice_request(&raw, len);
        assert!(parsed.valid);
        assert_eq!(parsed.spread, 3);

        let (raw, len) = request_buf("celtic|client-1");
        let parsed = parse_invoice_request(&raw, len);
        assert!(parsed.valid);
        assert_eq!(parsed.spread, 10);
    }

    #[test]
    fn rejects_malformed_requests() {
        let (raw, len) = request_buf("one");
        assert!(!parse_invoice_request(&raw, len).valid);

        let (raw, len) = request_buf("unknown|client-1");
        assert!(!parse_invoice_request(&raw, len).valid);

        let (raw, len) = request_buf("three|client-1");
        assert!(!parse_draw_request(&raw, len).valid);
    }

    #[test]
    fn parses_draw_request() {
        let (raw, len) =
            request_buf("three|client-1|abc123abc123abc123abc123abc123abc123");
        let parsed = parse_draw_request(&raw, len);
        assert!(parsed.valid);
        assert_eq!(parsed.spread, 3);
        assert_eq!(
            str::from_utf8(&parsed.client_id[..parsed.client_len as usize]).unwrap(),
            "client-1"
        );
        assert_eq!(
            str::from_utf8(&parsed.payment_hash[..parsed.hash_len as usize]).unwrap(),
            "abc123abc123abc123abc123abc123abc123"
        );
    }

    #[test]
    fn reading_generation_is_deterministic() {
        let (hash, hash_len) = hash_buf("0123456789abcdef0123456789abcdef");
        let (first, first_len) = build_reading_record(3, &hash, hash_len, true);
        let (second, second_len) = build_reading_record(3, &hash, hash_len, true);

        assert_eq!(first_len, second_len);
        assert_eq!(
            &first[..first_len as usize],
            &second[..second_len as usize]
        );
    }

    #[test]
    fn spread_card_counts_are_correct() {
        let (hash, hash_len) = hash_buf("fedcba9876543210fedcba9876543210");
        let cases = [(1u8, 1usize), (3u8, 3usize), (10u8, 10usize)];
        for (spread, expected_count) in cases {
            let (record, len) = build_reading_record(spread, &hash, hash_len, false);
            let text = str::from_utf8(&record[..len as usize]).unwrap();
            assert_eq!(text.matches("\"index\":").count(), expected_count);
            assert!(!text.contains("\"reversed\":true"));
        }
    }

    #[test]
    fn generated_cards_are_unique() {
        let (hash, hash_len) = hash_buf("unique-card-seed-for-boltar");
        let (record, len) = build_reading_record(10, &hash, hash_len, true);
        let text = str::from_utf8(&record[..len as usize]).unwrap();
        let mut seen = [false; 78];
        let mut offset = 0usize;
        while let Some(pos) = text[offset..].find("\"index\":") {
            let start = offset + pos + "\"index\":".len();
            let end = text[start..]
                .find(',')
                .map(|i| start + i)
                .unwrap_or(text.len());
            let index: usize = text[start..end].parse().unwrap();
            assert!(!seen[index], "duplicate card index {index}");
            seen[index] = true;
            offset = end;
        }
    }

    #[test]
    fn invoice_body_is_incoming_payment_only() {
        let mut amount = [0u8; 4096];
        amount[..2].copy_from_slice(b"21");
        let (body, len) = build_invoice_body(&amount, 2, 1);
        let text = str::from_utf8(&body[..len as usize]).unwrap();
        assert!(text.contains("\"out\":false"));
        assert!(text.contains("\"amount\":21"));
        assert!(text.contains("\"tag\":\"boltar\""));
    }
}
