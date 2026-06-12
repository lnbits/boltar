import asyncio
import json
import subprocess
from pathlib import Path

import pytest


EXT_DIR = Path(__file__).resolve().parents[1]


def test_config_is_wasm_extension_with_narrow_permissions():
    config = json.loads((EXT_DIR / "config.json").read_text())

    assert config["id"] == "boltar"
    assert config["extension_type"] == "wasm"
    assert config["payment_tags"] == ["boltar"]
    assert config["public_kv_keys"] == ["public_settings", "public_readings"]
    assert config["public_wasm_functions"] == [
        "public_create_invoice",
        "public_draw_reading",
        "generate_id",
        "noop",
    ]

    permission_ids = [permission["id"] for permission in config["permissions"]]
    assert permission_ids == [
        "ext.db.read_write",
        "api.POST:/api/v1/payments",
        "ext.payments.watch",
    ]
    assert "ext.db.sql" not in permission_ids

    payments_permission = next(
        permission
        for permission in config["permissions"]
        if permission["id"] == "api.POST:/api/v1/payments"
    )
    assert payments_permission["policy"] == {"payments_out": False}


@pytest.mark.parametrize(
    "relative_path",
    ["static/js/deck.js", "static/js/index.js", "static/js/public.js"],
)
def test_javascript_files_parse(relative_path):
    subprocess.run(
        ["node", "--check", relative_path],
        cwd=EXT_DIR,
        check=True,
    )


def test_tarot_card_assets_are_bundled():
    expected = {
        "00-TheFool.jpg",
        "01-TheMagician.jpg",
        "02-TheHighPriestess.jpg",
        "03-TheEmpress.jpg",
        "04-TheEmperor.jpg",
        "05-TheHierophant.jpg",
        "06-TheLovers.jpg",
        "07-TheChariot.jpg",
        "08-Strength.jpg",
        "09-TheHermit.jpg",
        "10-WheelOfFortune.jpg",
        "11-Justice.jpg",
        "12-TheHangedMan.jpg",
        "13-Death.jpg",
        "14-Temperance.jpg",
        "15-TheDevil.jpg",
        "16-TheTower.jpg",
        "17-TheStar.jpg",
        "18-TheMoon.jpg",
        "19-TheSun.jpg",
        "20-Judgement.jpg",
        "21-TheWorld.jpg",
        "CardBacks.jpg",
        *{f"Wands{i:02}.jpg" for i in range(1, 15)},
        *{f"Cups{i:02}.jpg" for i in range(1, 15)},
        *{f"Swords{i:02}.jpg" for i in range(1, 15)},
        *{f"Pentacles{i:02}.jpg" for i in range(1, 15)},
    }
    assets = {
        path.name for path in (EXT_DIR / "static" / "image" / "cards").glob("*.jpg")
    }

    assert assets == expected


def test_rust_unit_tests_pass():
    subprocess.run(
        ["cargo", "test", "--manifest-path", "wasm/rust-example/Cargo.toml"],
        cwd=EXT_DIR,
        check=True,
    )


def test_compiled_wasm_exists_and_exports_expected_handlers():
    wasm_path = EXT_DIR / "wasm" / "module.wasm"
    assert wasm_path.is_file(), "Run `make build-wasm` before extension tests."

    from wasmtime import Engine, Module

    module = Module.from_file(Engine(), wasm_path)
    exports = {export.name for export in module.exports}
    imports = {(import_.module, import_.name) for import_ in module.imports}

    assert {
        "memory",
        "public_create_invoice",
        "public_draw_reading",
        "generate_id",
        "noop",
    }.issubset(exports)

    assert {
        ("host", "db_get"),
        ("host", "db_set"),
        ("host", "db_secret_get"),
        ("host", "http_request"),
    }.issubset(imports)


def test_compiled_wasm_runs_through_lnbits_wasm_host(monkeypatch):
    from lnbits.settings import settings
    from lnbits.extensions.wasm.wasm_host.service import wasm_call

    monkeypatch.setattr(settings, "lnbits_extensions_path", str(EXT_DIR.parents[1]))
    result = asyncio.run(wasm_call("boltar", "noop", []))

    assert result == 0


def test_public_create_invoice_uses_configured_price_secret_and_incoming_payment():
    harness = WasmHarness()
    harness.kv["public_request:7"] = "three|client-7"
    harness.kv["price_three"] = "63"
    harness.secret_kv["wallet_inkey"] = "invoice-key"

    result = harness.call("public_create_invoice", 7)

    assert result == 0
    assert harness.http_requests == [
        {
            "method": "POST",
            "path": "/api/v1/payments",
            "body": {
                "out": False,
                "amount": 63,
                "unit": "sat",
                "memo": "Boltar three-card tarot reading",
                "extra": {"tag": "boltar"},
            },
            "api_key": "invoice-key",
        }
    ]
    response = json.loads(harness.kv["public_response:7"])
    assert response == {
        "payment_hash": "hash-from-host",
        "payment_request": "lnbc1boltar",
    }


def test_public_create_invoice_rejects_missing_configuration():
    harness = WasmHarness()
    harness.kv["public_request:8"] = "one|client-8"
    harness.kv["price_one"] = "21"

    result = harness.call("public_create_invoice", 8)

    assert result == 0
    assert harness.http_requests == []
    assert json.loads(harness.kv["public_response:8"]) == {
        "error": "Boltar is not configured"
    }


def test_public_draw_reading_requires_paid_payment_hash():
    harness = WasmHarness()
    harness.kv["public_request:9"] = "one|client-9|hash-paid"
    harness.kv["reading_paid:client-9"] = '{"payment_hash":"different"}'

    result = harness.call("public_draw_reading", 9)

    assert result == 0
    assert json.loads(harness.kv["public_response:9"]) == {
        "error": "Payment not confirmed"
    }
    assert "public_readings" not in harness.kv


def test_public_draw_reading_appends_shareable_reading_after_payment():
    harness = WasmHarness()
    harness.kv["public_request:10"] = "three|client-10|hash-paid"
    harness.kv["reading_paid:client-10"] = '{"payment_hash":"hash-paid"}'
    harness.kv["reversed_enabled"] = "false"

    result = harness.call("public_draw_reading", 10)

    assert result == 0
    response = json.loads(harness.kv["public_response:10"])
    readings = json.loads(harness.kv["public_readings"])
    assert response == readings[0]
    assert response["id"] == "hash-paid"
    assert response["payment_hash"] == "hash-paid"
    assert response["spread"] == "three"
    assert response["paid"] is True
    assert len(response["cards"]) == 3
    assert {card["position"] for card in response["cards"]} == {
        "Past",
        "Present",
        "Future",
    }
    assert all(card["reversed"] is False for card in response["cards"])


def test_make_check_passes():
    subprocess.run(["make", "check"], cwd=EXT_DIR, check=True)


class WasmHarness:
    def __init__(self):
        from wasmtime import (
            Caller,
            Config,
            Engine,
            Func,
            FuncType,
            Linker,
            Module,
            Store,
            ValType,
        )

        self.kv: dict[str, str] = {}
        self.secret_kv: dict[str, str] = {}
        self.http_requests: list[dict] = []

        config = Config()
        self.engine = Engine(config)
        self.store = Store(self.engine)
        self.module = Module.from_file(self.engine, EXT_DIR / "wasm" / "module.wasm")
        linker = Linker(self.engine)

        def read_bytes(caller: Caller, ptr: int, length: int) -> bytes:
            memory = caller.get("memory")
            return bytes(memory.read(caller, ptr, ptr + length))

        def write_bytes(caller: Caller, ptr: int, data: bytes) -> None:
            memory = caller.get("memory")
            memory.write(caller, data, ptr)

        def db_get(caller: Caller, key_ptr: int, key_len: int, out_ptr: int, out_len: int) -> int:
            key = read_bytes(caller, key_ptr, key_len).decode()
            data = self.kv.get(key, "").encode()[:out_len]
            write_bytes(caller, out_ptr, data)
            return len(data)

        def db_set(caller: Caller, key_ptr: int, key_len: int, val_ptr: int, val_len: int) -> int:
            key = read_bytes(caller, key_ptr, key_len).decode()
            value = read_bytes(caller, val_ptr, val_len).decode()
            self.kv[key] = value
            return len(value)

        def db_secret_get(
            caller: Caller, key_ptr: int, key_len: int, out_ptr: int, out_len: int
        ) -> int:
            key = read_bytes(caller, key_ptr, key_len).decode()
            data = self.secret_kv.get(key, "").encode()[:out_len]
            write_bytes(caller, out_ptr, data)
            return len(data)

        def db_secret_set(
            caller: Caller, key_ptr: int, key_len: int, val_ptr: int, val_len: int
        ) -> int:
            key = read_bytes(caller, key_ptr, key_len).decode()
            value = read_bytes(caller, val_ptr, val_len).decode()
            self.secret_kv[key] = value
            return len(value)

        def http_request(
            caller: Caller,
            method_ptr: int,
            method_len: int,
            path_ptr: int,
            path_len: int,
            body_ptr: int,
            body_len: int,
            key_ptr: int,
            key_len: int,
            out_ptr: int,
            out_len: int,
        ) -> int:
            method = read_bytes(caller, method_ptr, method_len).decode()
            path = read_bytes(caller, path_ptr, path_len).decode()
            body_raw = read_bytes(caller, body_ptr, body_len).decode()
            api_key = read_bytes(caller, key_ptr, key_len).decode()
            body = json.loads(body_raw)
            self.http_requests.append(
                {
                    "method": method,
                    "path": path,
                    "body": body,
                    "api_key": api_key,
                }
            )
            response = b'{"payment_hash":"hash-from-host","payment_request":"lnbc1boltar"}'
            response = response[:out_len]
            write_bytes(caller, out_ptr, response)
            return len(response)

        def host_func(params, results, callback):
            return Func(
                self.store,
                FuncType([ValType.i32() for _ in params], [ValType.i32()] if results else []),
                callback,
                access_caller=True,
            )

        linker.define(
            self.store,
            "host",
            "db_get",
            host_func(range(4), True, db_get),
        )
        linker.define(
            self.store,
            "host",
            "db_set",
            host_func(range(4), True, db_set),
        )
        linker.define(
            self.store,
            "host",
            "db_secret_get",
            host_func(range(4), True, db_secret_get),
        )
        linker.define(
            self.store,
            "host",
            "db_secret_set",
            host_func(range(4), True, db_secret_set),
        )
        linker.define(
            self.store,
            "host",
            "http_request",
            host_func(range(10), True, http_request),
        )
        linker.define(
            self.store,
            "host",
            "ws_publish",
            host_func(range(4), True, lambda *_args: 1),
        )
        self.instance = linker.instantiate(self.store, self.module)

    def call(self, name: str, *args: int) -> int:
        export = self.instance.exports(self.store)[name]
        return export(self.store, *args)
