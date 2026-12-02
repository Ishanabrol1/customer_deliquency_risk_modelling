"""SQLite persistence layer with graceful in-memory fallback for read-only serverless hosts."""
import json
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = ROOT / "data" / "aurelia.db"


class AppStorage:
    def __init__(self, db_path: Optional[Path] = None) -> None:
        env_path = os.getenv("AURELIA_DB_PATH", "").strip()
        target = Path(env_path) if env_path else (db_path or DEFAULT_DB_PATH)
        self._lock = threading.Lock()
        self._memory_mode = False
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            self._conn = sqlite3.connect(str(target), check_same_thread=False)
            self._conn.row_factory = sqlite3.Row
            self._init_schema()
        except OSError:
            self._memory_mode = True
            self._conn = sqlite3.connect(":memory:", check_same_thread=False)
            self._conn.row_factory = sqlite3.Row
            self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.executescript(
                """
                CREATE TABLE IF NOT EXISTS products (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    price_usd REAL NOT NULL,
                    materials_json TEXT NOT NULL,
                    colors_json TEXT NOT NULL,
                    features_json TEXT NOT NULL,
                    image TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS generations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    product_id TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    content_json TEXT NOT NULL,
                    checks_json TEXT NOT NULL,
                    summary_json TEXT NOT NULL,
                    latency_ms INTEGER DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS plugin_states (
                    plugin_id TEXT PRIMARY KEY,
                    enabled INTEGER NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    action TEXT NOT NULL,
                    target_id TEXT,
                    provider TEXT,
                    status TEXT NOT NULL,
                    latency_ms INTEGER DEFAULT 0,
                    detail TEXT,
                    created_at TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    def _now(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def seed_products_if_missing(self, products: List[Dict[str, Any]]) -> None:
        with self._lock:
            cur = self._conn.cursor()
            for p in products:
                cur.execute("SELECT 1 FROM products WHERE id = ?", (p["id"],))
                if cur.fetchone() is None:
                    cur.execute(
                        """
                        INSERT INTO products (id, name, category, price_usd, materials_json, colors_json, features_json, image, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            p["id"],
                            p["name"],
                            p["category"],
                            p["price_usd"],
                            json.dumps(p.get("materials", [])),
                            json.dumps(p.get("colors", [])),
                            json.dumps(p.get("features", [])),
                            p.get("image"),
                            self._now(),
                        ),
                    )
            self._conn.commit()

    def upsert_product(self, product: Dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO products (id, name, category, price_usd, materials_json, colors_json, features_json, image, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    category = excluded.category,
                    price_usd = excluded.price_usd,
                    materials_json = excluded.materials_json,
                    colors_json = excluded.colors_json,
                    features_json = excluded.features_json,
                    image = COALESCE(excluded.image, products.image)
                """,
                (
                    product["id"],
                    product["name"],
                    product["category"],
                    product["price_usd"],
                    json.dumps(product.get("materials", [])),
                    json.dumps(product.get("colors", [])),
                    json.dumps(product.get("features", [])),
                    product.get("image"),
                    self._now(),
                ),
            )
            self._conn.commit()

    def list_products(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM products ORDER BY rowid ASC").fetchall()
        return [
            {
                "id": r["id"],
                "name": r["name"],
                "category": r["category"],
                "price_usd": int(r["price_usd"]) if float(r["price_usd"]).is_integer() else float(r["price_usd"]),
                "materials": json.loads(r["materials_json"]),
                "colors": json.loads(r["colors_json"]),
                "features": json.loads(r["features_json"]),
                **({"image": r["image"]} if r["image"] else {}),
            }
            for r in rows
        ]

    def save_generation(
        self,
        product_id: str,
        provider: str,
        content: Dict[str, Any],
        checks: List[Dict[str, Any]],
        summary: Dict[str, Any],
        latency_ms: int = 0,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO generations (product_id, provider, content_json, checks_json, summary_json, latency_ms, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    product_id,
                    provider,
                    json.dumps(content),
                    json.dumps(checks),
                    json.dumps(summary),
                    latency_ms,
                    self._now(),
                ),
            )
            self._conn.commit()

    def get_latest_generation(self, product_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM generations WHERE product_id = ? ORDER BY id DESC LIMIT 1",
                (product_id,),
            ).fetchone()
        if not row:
            return None
        return {
            "provider": row["provider"],
            "content": json.loads(row["content_json"]),
            "checks": json.loads(row["checks_json"]),
            "summary": json.loads(row["summary_json"]),
            "latency_ms": row["latency_ms"],
            "created_at": row["created_at"],
        }

    def save_plugin_state(self, plugin_id: str, enabled: bool) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO plugin_states (plugin_id, enabled, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(plugin_id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at
                """,
                (plugin_id, 1 if enabled else 0, self._now()),
            )
            self._conn.commit()

    def get_plugin_states(self) -> Dict[str, bool]:
        with self._lock:
            rows = self._conn.execute("SELECT plugin_id, enabled FROM plugin_states").fetchall()
        return {r["plugin_id"]: bool(r["enabled"]) for r in rows}

    def log_event(
        self,
        action: str,
        status: str,
        target_id: Optional[str] = None,
        provider: Optional[str] = None,
        latency_ms: int = 0,
        detail: Optional[str] = None,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO audit_logs (action, target_id, provider, status, latency_ms, detail, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (action, target_id, provider, status, latency_ms, detail, self._now()),
            )
            self._conn.commit()

    def list_audit_logs(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?",
                (min(max(limit, 1), 200),),
            ).fetchall()
        return [dict(r) for r in rows]
