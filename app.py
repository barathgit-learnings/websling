import os
import re
import uuid
import requests
from functools import wraps
from flask import Flask, render_template, request, jsonify, session
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.environ.get("FLASK_SECRET_KEY", "change-this-before-deployment"),
    SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("COOKIE_SECURE", "false").lower() == "true",
)
APPS_SCRIPT_URL = os.environ.get("APPS_SCRIPT_URL", "").strip()
APPS_SCRIPT_API_KEY = os.environ.get("APPS_SCRIPT_API_KEY", "").strip()
EVENTS = {"ZERO SHOT": "12 Dec 2026", "SPEC TELEPATHY": "28 Dec 2026", "AUTO OPS": "28 Dec 2026"}
YEARS = {"Year I", "Year II", "Year III", "Year IV"}
SECTIONS = {"A", "B", "C", "D"}
DEPARTMENT = "Computer Science and Engineering"
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?[0-9][0-9 ()-]{6,18}[0-9]$")

class ServiceError(Exception): pass

def apps_script(action, **payload):
    if not APPS_SCRIPT_URL or not APPS_SCRIPT_API_KEY:
        raise ServiceError("Server is not configured. Set APPS_SCRIPT_URL and APPS_SCRIPT_API_KEY.")
    try:
        response = requests.post(APPS_SCRIPT_URL, json={"action": action, "api_key": APPS_SCRIPT_API_KEY, **payload}, timeout=20)
        response.raise_for_status(); data = response.json()
    except requests.RequestException as exc:
        raise ServiceError("Could not reach the registration database. Please try again.") from exc
    except ValueError as exc:
        raise ServiceError("The registration database returned an invalid response.") from exc
    if not data.get("ok"): raise ServiceError(data.get("error", "The request could not be completed."))
    return data

def json_error(message, status=400): return jsonify(ok=False, error=message), status
def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("leader_email"): return json_error("Please log in to continue.", 401)
        return fn(*args, **kwargs)
    return wrapper

def clean_email(value): return str(value or "").strip().lower()
def required_text(value, label):
    value = str(value or "").strip()
    if not value: raise ValueError(f"{label} is required.")
    return value
def validate_email(email, label):
    if not email or not EMAIL_RE.match(email): raise ValueError(f"Enter a valid {label} email address.")
def validate_phone(value, label):
    phone = required_text(value, f"{label} phone number")
    if not PHONE_RE.fullmatch(phone): raise ValueError(f"Enter a valid {label} phone number.")
    digits = re.sub(r"\D", "", phone)
    if not 8 <= len(digits) <= 15: raise ValueError(f"{label} phone number must contain 8 to 15 digits.")
    return phone
def validate_academics(data, label):
    year = required_text(data.get("year"), f"{label} year")
    section = required_text(data.get("section"), f"{label} section").upper()
    if year not in YEARS: raise ValueError(f"Select a valid {label} year.")
    if section not in SECTIONS: raise ValueError(f"Select a valid {label} section.")
    return {"department": DEPARTMENT, "year": year, "section": section}

def validate_team(data):
    event = str(data.get("event_name", "")).strip().upper()
    if event not in EVENTS: raise ValueError("Please select a valid event.")
    team_name = required_text(data.get("team_name"), "Team name")
    members = data.get("members")
    if not isinstance(members, list) or len(members) != 2: raise ValueError("A team must contain exactly 2 members.")
    cleaned=[]
    for i, member in enumerate(members, 1):
        if not isinstance(member, dict): raise ValueError(f"Member {i} details are invalid.")
        name=required_text(member.get("name"), f"Member {i} name")
        email=clean_email(member.get("email")); validate_email(email, f"Member {i}")
        phone=validate_phone(member.get("phone"), f"Member {i}")
        academic=validate_academics(member, f"Member {i}")
        cleaned.append({"name":name,"email":email,"phone":phone,**academic})
    leader=clean_email(session.get("leader_email"))
    if len({leader, cleaned[0]["email"], cleaned[1]["email"]}) != 3:
        raise ValueError("The team leader and both team members must use different email addresses.")
    return event, team_name, cleaned

@app.get("/")
def index(): return render_template("index.html", events=EVENTS, department=DEPARTMENT)

@app.post("/api/signup")
def signup():
    data=request.get_json(silent=True) or {}; email=clean_email(data.get("email")); password=str(data.get("password") or ""); confirm=str(data.get("confirm_password") or "")
    try:
        name=required_text(data.get("name"), "Name"); validate_email(email, "account"); phone=validate_phone(data.get("phone"), "Team lead")
        academic=validate_academics(data, "Team lead")
        if password != confirm: raise ValueError("Password and confirm password do not match.")
        if len(password)<8: raise ValueError("Password must be at least 8 characters long.")
        result=apps_script("register_user", user_id=str(uuid.uuid4()), leader_name=name, leader_email=email, phone=phone, **academic, password_hash=generate_password_hash(password))
        session.clear(); session["leader_email"]=email
        return jsonify(ok=True,email=email,message=result.get("message","Account created."))
    except ValueError as exc: return json_error(str(exc))
    except ServiceError as exc: return json_error(str(exc),409 if "already" in str(exc).lower() or "exists" in str(exc).lower() else 502)

@app.post("/api/login")
def login():
    data=request.get_json(silent=True) or {}; email=clean_email(data.get("email")); password=str(data.get("password") or "")
    try:
        validate_email(email,"account")
        if not password: raise ValueError("Enter your password.")
        result=apps_script("login_user",leader_email=email); stored_hash=result.get("password_hash","")
        if not stored_hash or not check_password_hash(stored_hash,password): return json_error("Invalid email or password.",401)
        session.clear(); session["leader_email"]=email
        return jsonify(ok=True,email=email,message="Welcome back.")
    except ValueError as exc: return json_error(str(exc))
    except ServiceError as exc: return json_error(str(exc),401 if "not found" in str(exc).lower() else 502)

@app.post("/api/logout")
def logout(): session.clear(); return jsonify(ok=True)

@app.get("/api/me")
@login_required
def me():
    try:
        result=apps_script("get_teams",leader_email=session["leader_email"])
        return jsonify(ok=True,email=session["leader_email"],leader=result.get("leader",{}),registrations=result.get("registrations",[]))
    except ServiceError as exc: return json_error(str(exc),502)

@app.post("/api/register")
@login_required
def register_team():
    data=request.get_json(silent=True) or {}
    try:
        event,team_name,members=validate_team(data)
        result=apps_script("register_team",registration_id=str(uuid.uuid4()),event_name=event,team_name=team_name,leader_email=session["leader_email"],members=members)
        return jsonify(ok=True,message=result.get("message","Team registered successfully."))
    except ValueError as exc: return json_error(str(exc))
    except ServiceError as exc: return json_error(str(exc),409 if "already registered" in str(exc).lower() or "already has" in str(exc).lower() else 502)

@app.post("/api/update")
@login_required
def update_team():
    data=request.get_json(silent=True) or {}; registration_id=str(data.get("registration_id","")).strip()
    if not registration_id: return json_error("Missing registration reference.")
    try:
        event,team_name,members=validate_team(data)
        result=apps_script("update_team",registration_id=registration_id,event_name=event,team_name=team_name,leader_email=session["leader_email"],members=members)
        return jsonify(ok=True,message=result.get("message","Team details updated."))
    except ValueError as exc: return json_error(str(exc))
    except ServiceError as exc:
        msg=str(exc); return json_error(msg,403 if "not authorized" in msg.lower() else (409 if "already registered" in msg.lower() else 502))

@app.errorhandler(404)
def not_found(_): return jsonify(ok=False,error="Not found."),404
if __name__=="__main__": app.run(host="127.0.0.1",port=5000,debug=os.environ.get("FLASK_DEBUG","false").lower()=="true")
