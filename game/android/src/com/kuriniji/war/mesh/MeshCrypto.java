package com.kuriniji.war.mesh;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;

/**
 * Room-code encryption for the Kuriniji War mesh.
 *
 * Wire format (identical to p2p-mesh/mesh.js):
 *   "KWP1" (4 bytes) | nonce (12) | GCM tag (16) | AES-256-GCM ciphertext (JSON envelope)
 *
 * Key derivation: PBKDF2-HMAC-SHA256, 120,000 iterations, 32-byte key, salt
 * "kuriniji-war/p2p-mesh/v1". Node.js and Java peers derive identical keys.
 */
public final class MeshCrypto {
    public static final byte[] MAGIC = {'K', 'W', 'P', '1'};
    public static final int PROTOCOL_VERSION = 1;
    public static final byte[] KDF_SALT = "kuriniji-war/p2p-mesh/v1".getBytes(StandardCharsets.UTF_8);
    private static final int KDF_ITERATIONS = 120000;
    private static final int NONCE_LEN = 12;
    private static final int TAG_LEN = 16;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, byte[]> KEY_CACHE = new ConcurrentHashMap<>();

    private MeshCrypto() {
    }

    public static byte[] deriveKey(String roomCode) {
        String room = roomCode == null ? "" : roomCode.trim().toUpperCase();
        if (room.length() < 4) throw new IllegalArgumentException("room code must be at least 4 characters");
        byte[] cached = KEY_CACHE.get(room);
        if (cached != null) return cached;
        byte[] key = pbkdf2(room);
        byte[] prev = KEY_CACHE.putIfAbsent(room, key);
        return prev != null ? prev : key;
    }

    /** Key used only for Nearby discovery beacons (not for room traffic). */
    public static byte[] discoveryKey() {
        String k = "\u0000nearby-discovery";
        byte[] cached = KEY_CACHE.get(k);
        if (cached != null) return cached;
        // Fixed, well-known passphrase: beacons are meant to be readable by every nearby
        // Kuriniji War device. Room traffic always uses the secret room code.
        byte[] key = pbkdf2("KURINIJI-WAR-NEARBY-V1");
        byte[] prev = KEY_CACHE.putIfAbsent(k, key);
        return prev != null ? prev : key;
    }

    private static byte[] pbkdf2(String secret) {
        try {
            PBEKeySpec spec = new PBEKeySpec(secret.toCharArray(), KDF_SALT, KDF_ITERATIONS, 256);
            SecretKeyFactory f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            return f.generateSecret(spec).getEncoded();
        } catch (Exception e) {
            throw new RuntimeException("PBKDF2 unavailable", e);
        }
    }

    public static String roomTag(String roomCode) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(roomCode.trim().toUpperCase().getBytes(StandardCharsets.UTF_8));
            return hex(d).substring(0, 16);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    public static String hex(byte[] data) {
        char[] out = new char[data.length * 2];
        final char[] digits = "0123456789abcdef".toCharArray();
        for (int i = 0; i < data.length; i++) {
            int v = data[i] & 0xff;
            out[i * 2] = digits[v >>> 4];
            out[i * 2 + 1] = digits[v & 0x0f];
        }
        return new String(out);
    }

    public static byte[] randomBytes(int n) {
        byte[] b = new byte[n];
        RANDOM.nextBytes(b);
        return b;
    }

    public static String randomHex(int bytes) {
        return hex(randomBytes(bytes));
    }

    /** Encrypt a JSON-serialisable envelope. */
    public static byte[] seal(byte[] key, Map<String, Object> envelope) {
        try {
            byte[] nonce = randomBytes(NONCE_LEN);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new javax.crypto.spec.SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            byte[] ctTag = cipher.doFinal(MiniJson.stringify(envelope).getBytes(StandardCharsets.UTF_8));
            int ctLen = ctTag.length - TAG_LEN;
            byte[] out = new byte[4 + NONCE_LEN + TAG_LEN + ctLen];
            System.arraycopy(MAGIC, 0, out, 0, 4);
            System.arraycopy(nonce, 0, out, 4, NONCE_LEN);
            // Java emits ciphertext||tag; the wire format wants tag before ciphertext.
            System.arraycopy(ctTag, ctLen, out, 16, TAG_LEN);
            System.arraycopy(ctTag, 0, out, 32, ctLen);
            return out;
        } catch (Exception e) {
            throw new RuntimeException("seal failed", e);
        }
    }

    /** Decrypt a datagram; returns null when corrupt, tampered or from another room. */
    public static Map<String, Object> open(byte[] key, byte[] packet, int length) {
        if (packet == null || length < 4 + NONCE_LEN + TAG_LEN + 2) return null;
        for (int i = 0; i < 4; i++) if (packet[i] != MAGIC[i]) return null;
        try {
            byte[] nonce = Arrays.copyOfRange(packet, 4, 16);
            int ctLen = length - 32; // 4 magic + 12 nonce + 16 tag are overhead
            byte[] ctTag = new byte[ctLen + TAG_LEN];
            System.arraycopy(packet, 32, ctTag, 0, ctLen);
            System.arraycopy(packet, 16, ctTag, ctLen, TAG_LEN);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new javax.crypto.spec.SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            byte[] plain = cipher.doFinal(ctTag);
            Object parsed = MiniJson.parse(new String(plain, StandardCharsets.UTF_8));
            return parsed instanceof Map ? castMap(parsed) : null;
        } catch (Exception e) {
            return null;
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Object o) {
        return (Map<String, Object>) o;
    }
}
