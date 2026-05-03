// ── Mock Analysis Data — Phishing Email Score 94/100 ────────────────────────

export interface PipelineStageMock {
  stage: string;
  label: string;
  group: string;
  status: "completed" | "failed" | "pending" | "running";
  duration_ms: number;
  provider?: string;
}

export interface IOCEntry {
  id: string;
  type: "URL" | "EMAIL" | "DOMAIN" | "IP" | "HASH" | "FILE";
  indicator: string;
  risk: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "CLEAN";
  sources: string[];
  context: string;
  first_seen: string;
}

export interface IPIntelligence {
  ip: string;
  threat_level: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  country: string;
  country_code: string;
  city: string;
  asn: string;
  org: string;
  abuse_confidence: number;
  virustotal_detections: number;
  virustotal_total: number;
  greynoise_classification: string;
  shodan_ports: number[];
  tags: string[];
  is_tor: boolean;
  is_proxy: boolean;
  lat: number;
  lon: number;
}

export interface URLResult {
  url: string;
  final_url: string;
  status: "PHISHING" | "MALWARE" | "CLEAN" | "SUSPICIOUS" | "ERROR";
  status_label: string;
  redirect_count: number;
  page_title: string;
  forms_detected: number;
  js_actions: string[];
  screenshot_available: boolean;
  response_code: number;
}

export interface AttachmentResult {
  filename: string;
  type: string;
  size_bytes: number;
  md5: string;
  sha1: string;
  sha256: string;
  vt_detections: number;
  vt_total: number;
  is_malicious: boolean;
  threat_name?: string;
  behavior: {
    processes: string[];
    network_calls: string[];
    file_modifications: string[];
  };
}

export interface AuthResult {
  protocol: "DKIM" | "SPF" | "DMARC";
  result: "PASS" | "FAIL" | "SOFTFAIL" | "NONE" | "NEUTRAL";
  details: string;
  selector?: string;
  domain?: string;
}

export interface MLResult {
  label: string;
  confidence: number;
  model_version: string;
  features_used: string[];
}

export interface MITRETechnique {
  technique_id: string;
  name: string;
  tactic: string;
  description: string;
}

export interface GraphNodeMock {
  id: string;
  type: "email" | "ip" | "domain" | "url" | "file";
  value: string;
  risk: "Critical" | "Suspicious" | "Safe";
  isMalicious: boolean;
  metadata?: Record<string, unknown>;
}

export interface GraphLinkMock {
  source: string;
  target: string;
  type: "contains" | "sent_from" | "resolves_to" | "attached_to";
}

export interface TerminalLogEntry {
  ts: string;
  level: "INFO" | "WARN" | "ERROR" | "DEBUG" | "SUCCESS";
  service: string;
  message: string;
}

export interface MockAnalysis {
  email_id: string;
  original_filename: string;
  sha256_hash: string;
  file_size_bytes: number;
  uploaded_at: string;
  model_version: string;

  // Email metadata
  from: string;
  from_name: string;
  from_domain: string;
  to: string;
  subject: string;
  date: string;
  message_id: string;
  reply_to?: string;

  // Scores
  threat_score: number;
  verdict: "CLEAN" | "SUSPICIOUS" | "MALICIOUS" | "CRITICAL";
  sub_scores: {
    authentication: number;
    content: number;
    network: number;
    sandbox: number;
  };

  // Auth
  authentication: AuthResult[];

  // IOCs
  iocs: IOCEntry[];

  // Network
  ip_intelligence: IPIntelligence[];

  // URLs
  url_results: URLResult[];

  // Attachments
  attachments: AttachmentResult[];

  // ML
  ml_result: MLResult;

  // MITRE
  mitre_techniques: MITRETechnique[];

  // Graph
  graph_data: {
    nodes: GraphNodeMock[];
    links: GraphLinkMock[];
  };

  // Raw headers
  raw_headers: string;

  // Terminal log
  terminal_log: TerminalLogEntry[];

  // Pipeline stages
  pipeline_stages: PipelineStageMock[];

  // Quick stats
  stats: {
    urls_extracted: number;
    attachments: number;
    ips_found: number;
    domains_found: number;
    ioc_count: number;
    processing_time_s: number;
  };
}

export const MOCK_ANALYSIS: MockAnalysis = {
  email_id: "a4f2c891-3d7e-4b12-9c6a-f8e0d1234567",
  original_filename: "paypal-security-alert.eml",
  sha256_hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  file_size_bytes: 48320,
  uploaded_at: "2026-05-03T09:14:22Z",
  model_version: "deepmail-v2.4.1",

  from: "security@paypal-secure-login.ru",
  from_name: "PayPal Security",
  from_domain: "paypal-secure-login.ru",
  to: "victim@company.com",
  subject: "[URGENT] Your PayPal account has been compromised",
  date: "2026-05-03T08:47:11Z",
  message_id: "<20260503084711.paypal-secure-login.ru.1337@mx1.paypal-secure-login.ru>",
  reply_to: "no-reply@paypal-accounts-verify.com",

  threat_score: 94,
  verdict: "CRITICAL",
  sub_scores: {
    authentication: 89,
    content: 92,
    network: 87,
    sandbox: 96,
  },

  authentication: [
    {
      protocol: "DKIM",
      result: "FAIL",
      details: "Signature validation failed: public key mismatch for selector 'pp2026' at paypal.com",
      selector: "pp2026",
      domain: "paypal.com",
    },
    {
      protocol: "SPF",
      result: "SOFTFAIL",
      details: "~all: IP 185.220.101.42 not in authorized sender range for paypal-secure-login.ru",
      domain: "paypal-secure-login.ru",
    },
    {
      protocol: "DMARC",
      result: "FAIL",
      details: "DMARC policy: reject. Neither DKIM nor SPF alignment passed. From domain: paypal-secure-login.ru",
      domain: "paypal-secure-login.ru",
    },
  ],

  iocs: [
    {
      id: "ioc-001",
      type: "URL",
      indicator: "http://paypal-secure-login.ru/verify/account?token=xK92mNpQ",
      risk: "CRITICAL",
      sources: ["VirusTotal", "URLhaus", "PhishTank"],
      context: "Credential harvesting page mimicking PayPal login",
      first_seen: "2026-04-28T14:22:00Z",
    },
    {
      id: "ioc-002",
      type: "URL",
      indicator: "http://185.220.101.42/payload/invoice_viewer.exe",
      risk: "CRITICAL",
      sources: ["VirusTotal", "AbuseIPDB"],
      context: "Direct IP malware download — executable payload",
      first_seen: "2026-04-29T08:11:00Z",
    },
    {
      id: "ioc-003",
      type: "URL",
      indicator: "https://paypal-accounts-verify.com/login.php",
      risk: "HIGH",
      sources: ["PhishTank", "Google SafeBrowsing"],
      context: "Phishing login page with credential exfiltration",
      first_seen: "2026-04-30T16:45:00Z",
    },
    {
      id: "ioc-004",
      type: "URL",
      indicator: "http://track.paypal-secure-login.ru/open?id=user123&cid=abc",
      risk: "HIGH",
      sources: ["URLscan.io"],
      context: "Email open tracking pixel with user identification",
      first_seen: "2026-05-01T09:00:00Z",
    },
    {
      id: "ioc-005",
      type: "URL",
      indicator: "https://cdn.paypal-secure-login.ru/assets/logo.png",
      risk: "MEDIUM",
      sources: ["URLscan.io"],
      context: "Hosted asset from malicious domain",
      first_seen: "2026-05-01T09:00:00Z",
    },
    {
      id: "ioc-006",
      type: "IP",
      indicator: "185.220.101.42",
      risk: "CRITICAL",
      sources: ["AbuseIPDB", "GreyNoise", "Shodan"],
      context: "Tor exit node, Romania, abuse confidence 87%",
      first_seen: "2026-04-15T00:00:00Z",
    },
    {
      id: "ioc-007",
      type: "IP",
      indicator: "91.108.4.67",
      risk: "HIGH",
      sources: ["AbuseIPDB", "Shodan"],
      context: "Netherlands VPS, known phishing infrastructure",
      first_seen: "2026-04-20T00:00:00Z",
    },
    {
      id: "ioc-008",
      type: "HASH",
      indicator: "4a8a08f09d37b73795649038408b5f33",
      risk: "CRITICAL",
      sources: ["VirusTotal", "MalwareBazaar"],
      context: "invoice.pdf — Detected: FormBook stealer dropper (12/94 engines)",
      first_seen: "2026-04-27T00:00:00Z",
    },
  ],

  ip_intelligence: [
    {
      ip: "185.220.101.42",
      threat_level: "CRITICAL",
      country: "Romania",
      country_code: "RO",
      city: "Bucharest",
      asn: "AS60474",
      org: "Privax Ltd / Anonymous VPN",
      abuse_confidence: 87,
      virustotal_detections: 54,
      virustotal_total: 94,
      greynoise_classification: "malicious",
      shodan_ports: [22, 80, 443, 4444, 8080, 9050],
      tags: ["tor-exit", "phishing", "c2", "anonymous-vpn", "malware-distribution"],
      is_tor: true,
      is_proxy: true,
      lat: 44.4323,
      lon: 26.1063,
    },
    {
      ip: "91.108.4.67",
      threat_level: "HIGH",
      country: "Netherlands",
      country_code: "NL",
      city: "Amsterdam",
      asn: "AS174",
      org: "Cogent Communications / Bulletproof Hosting",
      abuse_confidence: 62,
      virustotal_detections: 23,
      virustotal_total: 94,
      greynoise_classification: "suspicious",
      shodan_ports: [21, 22, 25, 80, 443, 3306],
      tags: ["phishing-host", "bulletproof-hosting", "spam-source"],
      is_tor: false,
      is_proxy: false,
      lat: 52.3676,
      lon: 4.9041,
    },
  ],

  url_results: [
    {
      url: "http://paypal-secure-login.ru/verify/account?token=xK92mNpQ",
      final_url: "http://paypal-secure-login.ru/verify/account/collect",
      status: "PHISHING",
      status_label: "PHISHING DETECTED",
      redirect_count: 2,
      page_title: "PayPal - Verify Your Account",
      forms_detected: 1,
      js_actions: ["form_submit_capture", "keylogger_attach", "redirect_on_submit"],
      screenshot_available: true,
      response_code: 200,
    },
    {
      url: "http://185.220.101.42/payload/invoice_viewer.exe",
      final_url: "http://185.220.101.42/payload/invoice_viewer.exe",
      status: "MALWARE",
      status_label: "MALWARE DOWNLOAD",
      redirect_count: 0,
      page_title: "",
      forms_detected: 0,
      js_actions: [],
      screenshot_available: false,
      response_code: 200,
    },
    {
      url: "https://paypal-accounts-verify.com/login.php",
      final_url: "https://paypal-accounts-verify.com/harvest/collect.php",
      status: "PHISHING",
      status_label: "CREDENTIAL HARVEST",
      redirect_count: 1,
      page_title: "Secure PayPal Login",
      forms_detected: 2,
      js_actions: ["credential_post", "anti_debug", "iframe_overlay"],
      screenshot_available: true,
      response_code: 200,
    },
    {
      url: "http://track.paypal-secure-login.ru/open?id=user123&cid=abc",
      final_url: "http://track.paypal-secure-login.ru/open?id=user123&cid=abc",
      status: "SUSPICIOUS",
      status_label: "TRACKING PIXEL",
      redirect_count: 0,
      page_title: "",
      forms_detected: 0,
      js_actions: ["beacon_fire", "user_id_exfil"],
      screenshot_available: false,
      response_code: 200,
    },
    {
      url: "https://cdn.paypal-secure-login.ru/assets/logo.png",
      final_url: "https://cdn.paypal-secure-login.ru/assets/logo.png",
      status: "SUSPICIOUS",
      status_label: "MALICIOUS DOMAIN ASSET",
      redirect_count: 0,
      page_title: "",
      forms_detected: 0,
      js_actions: [],
      screenshot_available: false,
      response_code: 200,
    },
  ],

  attachments: [
    {
      filename: "invoice.pdf",
      type: "application/pdf",
      size_bytes: 892416,
      md5: "4a8a08f09d37b73795649038408b5f33",
      sha1: "da39a3ee5e6b4b0d3255bfef95601890afd80709",
      sha256: "b94f6f125c79e3a5ffaa826f584c10d52ada669e6762051b826b55776d05a8ad",
      vt_detections: 12,
      vt_total: 94,
      is_malicious: true,
      threat_name: "Trojan.FormBook.Dropper",
      behavior: {
        processes: [
          "invoice.pdf → AcroRd32.exe (spawned)",
          "AcroRd32.exe → cmd.exe /c powershell.exe -nop -w hidden -enc [base64]",
          "powershell.exe → net.exe user /add backdoor P@ssw0rd123",
          "powershell.exe → reg.exe ADD HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        ],
        network_calls: [
          "POST http://185.220.101.42:8080/gate.php (C2 beacon)",
          "GET http://185.220.101.42/config/config.bin (config fetch)",
          "DNS resolve: paypal-secure-login.ru → 185.220.101.42",
        ],
        file_modifications: [
          "%TEMP%\\invoice_viewer.exe (dropped)",
          "%APPDATA%\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\updater.exe (persistence)",
          "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run: 'WindowsUpdater' added",
        ],
      },
    },
    {
      filename: "logo.png",
      type: "image/png",
      size_bytes: 14238,
      md5: "d41d8cd98f00b204e9800998ecf8427e",
      sha1: "adc83b19e793491b1c6ea0fd8b46cd9f32e592fc",
      sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      vt_detections: 0,
      vt_total: 94,
      is_malicious: false,
      behavior: {
        processes: [],
        network_calls: [],
        file_modifications: [],
      },
    },
  ],

  ml_result: {
    label: "PHISHING",
    confidence: 99.7,
    model_version: "deepmail-bert-v4.2",
    features_used: [
      "header_auth_failure_pattern",
      "domain_typosquatting_score",
      "urgency_keyword_density",
      "link_obfuscation_ratio",
      "sender_display_mismatch",
      "attachment_entropy_score",
      "brand_impersonation_fingerprint",
    ],
  },

  mitre_techniques: [
    {
      technique_id: "T1566.001",
      name: "Spearphishing Attachment",
      tactic: "Initial Access",
      description: "Malicious PDF attachment (invoice.pdf) used as dropper for FormBook stealer. File exploits PDF reader vulnerability to execute embedded JavaScript.",
    },
    {
      technique_id: "T1566.002",
      name: "Spearphishing Link",
      tactic: "Initial Access",
      description: "Multiple embedded URLs directing to credential harvesting pages mimicking PayPal login portal. DKIM/SPF/DMARC all failed indicating domain spoofing.",
    },
    {
      technique_id: "T1204.001",
      name: "Malicious Link",
      tactic: "Execution",
      description: "User interaction required to trigger payload — link leads to direct executable download from Tor exit node IP 185.220.101.42.",
    },
  ],

  graph_data: {
    nodes: [
      { id: "email:main", type: "email", value: "paypal-security-alert.eml", risk: "Critical", isMalicious: true },
      { id: "email:sender", type: "email", value: "security@paypal-secure-login.ru", risk: "Critical", isMalicious: true },
      { id: "ip:185.220.101.42", type: "ip", value: "185.220.101.42", risk: "Critical", isMalicious: true },
      { id: "ip:91.108.4.67", type: "ip", value: "91.108.4.67", risk: "Critical", isMalicious: true },
      { id: "ip:208.67.222.222", type: "ip", value: "208.67.222.222", risk: "Safe", isMalicious: false },
      { id: "ip:8.8.8.8", type: "ip", value: "8.8.8.8", risk: "Safe", isMalicious: false },
      { id: "ip:172.16.0.1", type: "ip", value: "172.16.0.1", risk: "Suspicious", isMalicious: false },
      { id: "domain:paypal-secure-login.ru", type: "domain", value: "paypal-secure-login.ru", risk: "Critical", isMalicious: true },
      { id: "domain:paypal-accounts-verify.com", type: "domain", value: "paypal-accounts-verify.com", risk: "Critical", isMalicious: true },
      { id: "domain:paypal.com", type: "domain", value: "paypal.com", risk: "Safe", isMalicious: false },
      { id: "domain:track.paypal-secure-login.ru", type: "domain", value: "track.paypal-secure-login.ru", risk: "Critical", isMalicious: true },
      { id: "domain:cdn.paypal-secure-login.ru", type: "domain", value: "cdn.paypal-secure-login.ru", risk: "Critical", isMalicious: true },
      { id: "domain:mx1.paypal-secure-login.ru", type: "domain", value: "mx1.paypal-secure-login.ru", risk: "Critical", isMalicious: true },
      { id: "domain:company.com", type: "domain", value: "company.com", risk: "Safe", isMalicious: false },
      { id: "domain:google.com", type: "domain", value: "google.com", risk: "Safe", isMalicious: false },
      { id: "url:verify", type: "url", value: "http://paypal-secure-login.ru/verify/account", risk: "Critical", isMalicious: true },
      { id: "url:payload", type: "url", value: "http://185.220.101.42/payload/invoice_viewer.exe", risk: "Critical", isMalicious: true },
      { id: "url:login", type: "url", value: "https://paypal-accounts-verify.com/login.php", risk: "Critical", isMalicious: true },
      { id: "url:track", type: "url", value: "http://track.paypal-secure-login.ru/open", risk: "Suspicious", isMalicious: false },
      { id: "url:cdn", type: "url", value: "https://cdn.paypal-secure-login.ru/assets/logo.png", risk: "Suspicious", isMalicious: false },
      { id: "url:safe-link", type: "url", value: "https://www.paypal.com/help/contact", risk: "Safe", isMalicious: false },
      { id: "url:unsubscribe", type: "url", value: "http://paypal-secure-login.ru/unsubscribe", risk: "Critical", isMalicious: true },
      { id: "file:invoice", type: "file", value: "invoice.pdf (FormBook dropper)", risk: "Critical", isMalicious: true },
      { id: "file:logo", type: "file", value: "logo.png (clean)", risk: "Safe", isMalicious: false },
    ],
    links: [
      { source: "email:main", target: "email:sender", type: "sent_from" },
      { source: "email:main", target: "url:verify", type: "contains" },
      { source: "email:main", target: "url:payload", type: "contains" },
      { source: "email:main", target: "url:login", type: "contains" },
      { source: "email:main", target: "url:track", type: "contains" },
      { source: "email:main", target: "url:cdn", type: "contains" },
      { source: "email:main", target: "url:safe-link", type: "contains" },
      { source: "email:main", target: "url:unsubscribe", type: "contains" },
      { source: "email:main", target: "file:invoice", type: "attached_to" },
      { source: "email:main", target: "file:logo", type: "attached_to" },
      { source: "email:sender", target: "domain:paypal-secure-login.ru", type: "resolves_to" },
      { source: "domain:paypal-secure-login.ru", target: "ip:185.220.101.42", type: "resolves_to" },
      { source: "domain:paypal-accounts-verify.com", target: "ip:91.108.4.67", type: "resolves_to" },
      { source: "domain:track.paypal-secure-login.ru", target: "ip:185.220.101.42", type: "resolves_to" },
      { source: "domain:cdn.paypal-secure-login.ru", target: "ip:185.220.101.42", type: "resolves_to" },
      { source: "domain:mx1.paypal-secure-login.ru", target: "ip:91.108.4.67", type: "resolves_to" },
      { source: "url:verify", target: "domain:paypal-secure-login.ru", type: "resolves_to" },
      { source: "url:payload", target: "ip:185.220.101.42", type: "resolves_to" },
      { source: "url:login", target: "domain:paypal-accounts-verify.com", type: "resolves_to" },
      { source: "url:track", target: "domain:track.paypal-secure-login.ru", type: "resolves_to" },
      { source: "url:cdn", target: "domain:cdn.paypal-secure-login.ru", type: "resolves_to" },
      { source: "url:safe-link", target: "domain:paypal.com", type: "resolves_to" },
      { source: "url:unsubscribe", target: "domain:paypal-secure-login.ru", type: "resolves_to" },
      { source: "file:invoice", target: "ip:185.220.101.42", type: "resolves_to" },
      { source: "ip:185.220.101.42", target: "domain:paypal-secure-login.ru", type: "resolves_to" },
      { source: "ip:91.108.4.67", target: "domain:paypal-accounts-verify.com", type: "resolves_to" },
      { source: "email:main", target: "ip:208.67.222.222", type: "contains" },
      { source: "email:main", target: "ip:8.8.8.8", type: "contains" },
      { source: "domain:company.com", target: "ip:172.16.0.1", type: "resolves_to" },
      { source: "ip:172.16.0.1", target: "domain:company.com", type: "resolves_to" },
      { source: "email:main", target: "domain:company.com", type: "contains" },
      { source: "url:safe-link", target: "domain:google.com", type: "resolves_to" },
      { source: "email:main", target: "domain:paypal.com", type: "contains" },
    ],
  },

  raw_headers: `Delivered-To: victim@company.com
Received: from mx1.paypal-secure-login.ru (mx1.paypal-secure-login.ru [91.108.4.67])
        by mx.company.com (Postfix) with ESMTP id A4F2C891
        for <victim@company.com>; Sat,  3 May 2026 08:47:15 +0000 (UTC)
Received: from smtp.paypal-secure-login.ru ([185.220.101.42])
        by mx1.paypal-secure-login.ru with ESMTPS id xK92mNpQ.1
        for <victim@company.com>; Sat,  3 May 2026 08:47:11 +0000
Received: from [10.0.0.1] (unknown [185.220.101.42])
        by smtp.paypal-secure-login.ru (Postfix) with ESMTP id 1337BEEF
        for <victim@company.com>; Sat,  3 May 2026 08:47:09 +0000 (UTC)
Authentication-Results: mx.company.com;
        dkim=fail (signature verification failed) header.d=paypal.com header.s=pp2026;
        spf=softfail (domain of paypal-secure-login.ru does not designate 185.220.101.42 as permitted sender);
        dmarc=fail (p=REJECT dis=REJECT) header.from=paypal-secure-login.ru
DKIM-Signature: v=1; a=rsa-sha256; c=relaxed/relaxed; d=paypal.com; s=pp2026;
        bh=47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=; b=FORGED_SIGNATURE_ABC123
X-Spam-Status: Yes, score=8.4 required=5.0 tests=PHISHING_LINK,URI_TRUNCATED,
        DKIM_INVALID,SPF_SOFTFAIL,DMARC_FAIL autolearn=spam version=3.4.6
X-Spam-Flag: YES
X-Original-To: victim@company.com
From: "PayPal Security" <security@paypal-secure-login.ru>
Reply-To: no-reply@paypal-accounts-verify.com
To: victim@company.com
Subject: [URGENT] Your PayPal account has been compromised
Date: Sat, 03 May 2026 08:47:09 +0000
Message-ID: <20260503084711.paypal-secure-login.ru.1337@mx1.paypal-secure-login.ru>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="==paypal_boundary_xK92mNpQ=="
X-Mailer: PHPMailer 6.6.4 (https://github.com/PHPMailer/PHPMailer)
X-Priority: 1 (Highest)
Importance: High`,

  terminal_log: [
    { ts: "09:14:22.001", level: "INFO",    service: "INGESTION",    message: "Email received: paypal-security-alert.eml (48320 bytes, SHA256: e3b0c44...)" },
    { ts: "09:14:22.045", level: "INFO",    service: "VALIDATION",   message: "File type validation: PASS (RFC 5322 compliant .eml)" },
    { ts: "09:14:22.102", level: "INFO",    service: "VALIDATION",   message: "Magic bytes check: PASS (From: header present at offset 0)" },
    { ts: "09:14:22.148", level: "INFO",    service: "PARSE",        message: "Email parsed: 2 MIME parts, 2 attachments detected" },
    { ts: "09:14:22.312", level: "WARN",    service: "AUTH",         message: "DKIM verification FAIL: signature does not match public key for d=paypal.com s=pp2026" },
    { ts: "09:14:22.445", level: "WARN",    service: "AUTH",         message: "SPF check SOFTFAIL: 185.220.101.42 ~all for paypal-secure-login.ru" },
    { ts: "09:14:22.501", level: "ERROR",   service: "AUTH",         message: "DMARC policy FAIL (reject): neither DKIM nor SPF alignment passed" },
    { ts: "09:14:22.612", level: "INFO",    service: "IOC",          message: "Extracting IOCs from email body and headers..." },
    { ts: "09:14:22.789", level: "SUCCESS", service: "IOC",          message: "Extracted 8 IOCs: 5 URLs, 2 IPs, 1 file hash" },
    { ts: "09:14:23.002", level: "INFO",    service: "THREAT-INTEL", message: "Querying AbuseIPDB for 185.220.101.42..." },
    { ts: "09:14:23.187", level: "ERROR",   service: "THREAT-INTEL", message: "AbuseIPDB: 185.220.101.42 — confidence 87%, Tor exit node (AS60474, Romania)" },
    { ts: "09:14:23.344", level: "ERROR",   service: "THREAT-INTEL", message: "VirusTotal: 185.220.101.42 — 54/94 engines flagged as malicious" },
    { ts: "09:14:23.512", level: "WARN",    service: "THREAT-INTEL", message: "AbuseIPDB: 91.108.4.67 — confidence 62%, suspicious (Netherlands)" },
    { ts: "09:14:24.001", level: "INFO",    service: "SANDBOX",      message: "Detonating URL: http://paypal-secure-login.ru/verify/account..." },
    { ts: "09:14:25.433", level: "ERROR",   service: "SANDBOX",      message: "URL detonation result: PHISHING — credential harvesting form detected (2 forms, keylogger JS)" },
    { ts: "09:14:25.789", level: "INFO",    service: "SANDBOX",      message: "Detonating attachment: invoice.pdf (892KB) in Firecracker VM..." },
    { ts: "09:14:27.234", level: "ERROR",   service: "SANDBOX",      message: "Attachment verdict: MALICIOUS — FormBook dropper (12/94 VT engines)" },
    { ts: "09:14:27.456", level: "ERROR",   service: "SANDBOX",      message: "Behavioral analysis: powershell exec, C2 beacon to 185.220.101.42:8080, persistence via Run key" },
    { ts: "09:14:27.891", level: "INFO",    service: "ML",           message: "Running DeepMail BERT classifier v4.2..." },
    { ts: "09:14:28.123", level: "ERROR",   service: "ML",           message: "ML verdict: PHISHING (confidence: 99.7%) — Final threat score: 94/100 [CRITICAL]" },
  ],

  pipeline_stages: [
    { stage: "parse",          label: "Parse Email",       group: "INGESTION",         status: "completed", duration_ms: 147,  provider: undefined },
    { stage: "header",         label: "Header Analysis",   group: "AUTHENTICATION",    status: "completed", duration_ms: 89,   provider: undefined },
    { stage: "dkim",           label: "DKIM Verification", group: "AUTHENTICATION",    status: "completed", duration_ms: 203,  provider: "OpenDKIM" },
    { stage: "spf",            label: "SPF Check",         group: "AUTHENTICATION",    status: "completed", duration_ms: 156,  provider: "pyspf" },
    { stage: "dmarc",          label: "DMARC Policy",      group: "AUTHENTICATION",    status: "completed", duration_ms: 112,  provider: "OpenDMARC" },
    { stage: "geo",            label: "Geolocation",       group: "THREAT INTELLIGENCE", status: "completed", duration_ms: 341, provider: "MaxMind" },
    { stage: "ip",             label: "IP Reputation",     group: "THREAT INTELLIGENCE", status: "completed", duration_ms: 892, provider: "AbuseIPDB" },
    { stage: "intel",          label: "Threat Intel",      group: "THREAT INTELLIGENCE", status: "completed", duration_ms: 1234, provider: "VirusTotal" },
    { stage: "ioc",            label: "IOC Extraction",    group: "CONTENT ANALYSIS",  status: "completed", duration_ms: 177,  provider: undefined },
    { stage: "body",           label: "Body Analysis",     group: "CONTENT ANALYSIS",  status: "completed", duration_ms: 443,  provider: undefined },
    { stage: "sandbox_url",    label: "URL Sandbox",       group: "SANDBOX",           status: "completed", duration_ms: 2341, provider: "Firecracker" },
    { stage: "sandbox_file",   label: "File Sandbox",      group: "SANDBOX",           status: "completed", duration_ms: 1893, provider: "Firecracker" },
    { stage: "sandbox_dynamic",label: "Dynamic Analysis",  group: "SANDBOX",           status: "completed", duration_ms: 987,  provider: "Cuckoo" },
    { stage: "hashdb",         label: "Hash Lookup",       group: "CLASSIFICATION",    status: "completed", duration_ms: 234,  provider: "MalwareBazaar" },
    { stage: "scoring",        label: "Threat Scoring",    group: "CLASSIFICATION",    status: "completed", duration_ms: 56,   provider: undefined },
    { stage: "ml",             label: "ML Model",          group: "CLASSIFICATION",    status: "completed", duration_ms: 334,  provider: "deepmail-bert-v4.2" },
    { stage: "graph",          label: "Graph Building",    group: "REPORTING",         status: "completed", duration_ms: 223,  provider: undefined },
    { stage: "report",         label: "Report Generation", group: "REPORTING",         status: "completed", duration_ms: 112,  provider: undefined },
  ],

  stats: {
    urls_extracted: 8,
    attachments: 2,
    ips_found: 2,
    domains_found: 5,
    ioc_count: 8,
    processing_time_s: 8.1,
  },
};
