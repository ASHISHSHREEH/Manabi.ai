"""Backend admin CLI.

Usage:
    python -m app.cli create-admin

Prompts interactively for email, display name, and password (never echoed), provisions
a TOTP MFA secret, and requires a valid authenticator code to confirm enrolment before
creating the admin. No credentials are seeded or stored in the repo.
"""
from __future__ import annotations

import argparse
import getpass
import sys

from app.database import SessionLocal
from app.services.admin import create_admin_account
from app.services.totp import generate_totp_secret, provisioning_uri, verify_totp


def _create_admin_interactive() -> int:
    print("== Create Manabi Prep admin ==")
    email = input("Admin email: ").strip().lower()
    display_name = input("Display name: ").strip()
    password = getpass.getpass("Password (min 8 chars): ")
    confirm = getpass.getpass("Confirm password: ")
    if password != confirm:
        print("Passwords do not match.", file=sys.stderr)
        return 1
    if len(password) < 8:
        print("Password must be at least 8 characters.", file=sys.stderr)
        return 1

    secret = generate_totp_secret()
    print("\nScan this in your authenticator app (Google Authenticator, Authy, 1Password):")
    print(f"  otpauth URI: {provisioning_uri(secret, email)}")
    print(f"  Manual secret: {secret}\n")

    code = input("Enter the 6-digit code from your authenticator to confirm: ").strip()
    if not verify_totp(secret, code):
        print("That code was not valid. Setup aborted — no admin created.", file=sys.stderr)
        return 1

    try:
        with SessionLocal() as db:
            user = create_admin_account(
                db,
                email=email,
                display_name=display_name,
                password=password,
                mfa_secret=secret,
            )
    except ValueError as exc:
        print(f"Could not create admin: {exc}", file=sys.stderr)
        return 1

    print(f"\nAdmin created: {user.email} (id {user.id}). MFA is required at login.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.cli", description="Manabi Prep admin tools")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("create-admin", help="Create the first/another admin (interactive, with MFA)")

    args = parser.parse_args(argv)
    if args.command == "create-admin":
        return _create_admin_interactive()
    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
