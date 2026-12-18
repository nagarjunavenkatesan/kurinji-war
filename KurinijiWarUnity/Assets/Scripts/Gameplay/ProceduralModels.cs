using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public class BlasterRig
    {
        public GameObject root;
        public Transform muzzle;
        public LineRenderer laserBeam;
        public Light flashlight;
        public GameObject reflexSight;
        public Renderer[] glowRenderers;
    }

    /// <summary>
    /// Procedural PBR 3D builders for blasters, tactical rail attachments,
    /// AR drones, boss motherships, and holographic player operators.
    /// </summary>
    public static class ProceduralModels
    {
        public static Material MakeMaterial(Color color, float metallic = 0.4f, float smoothness = 0.6f, Color? emission = null, float emissionIntensity = 1.6f)
        {
            Shader s = Shader.Find("Standard");
            if (s == null) s = Shader.Find("Legacy Shaders/Diffuse");
            Material m = new Material(s);
            m.color = color;
            if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", metallic);
            if (m.HasProperty("_Glossiness")) m.SetFloat("_Glossiness", smoothness);
            if (emission.HasValue)
            {
                m.EnableKeyword("_EMISSION");
                m.SetColor("_EmissionColor", emission.Value * emissionIntensity);
            }
            return m;
        }

        public static Material MakeUnlitGlow(Color color)
        {
            Shader s = Shader.Find("Unlit/Color");
            if (s == null) s = Shader.Find("Sprites/Default");
            Material m = new Material(s);
            m.color = color;
            return m;
        }

        private static GameObject Part(string name, PrimitiveType type, Transform parent, Vector3 pos, Vector3 scale, Material mat, Vector3 rot = default)
        {
            GameObject go = GameObject.CreatePrimitive(type);
            go.name = name;
            Object.Destroy(go.GetComponent<Collider>());
            go.transform.SetParent(parent, false);
            go.transform.localPosition = pos;
            go.transform.localRotation = Quaternion.Euler(rot);
            go.transform.localScale = scale;
            go.GetComponent<Renderer>().sharedMaterial = mat;
            return go;
        }

        public static BlasterRig BuildBlaster(WeaponId weaponId, string skinId, string sightId, string laserId, string lightId, Transform parent = null)
        {
            WeaponSpec w = GameConfig.GetWeapon(weaponId);
            SkinSpec skin = GameConfig.GetSkin(skinId);
            AttachmentSpec sight = GameConfig.GetAttachment(sightId);
            AttachmentSpec laser = GameConfig.GetAttachment(laserId);
            AttachmentSpec light = GameConfig.GetAttachment(lightId);

            Color glowCol = skin.id == "standard" ? w.accent : skin.glow;
            Material mPrimary = MakeMaterial(skin.primary, skin.metallic, skin.smoothness);
            Material mSecondary = MakeMaterial(skin.secondary, skin.metallic * 0.8f, skin.smoothness);
            Material mGlow = MakeMaterial(glowCol, 0.1f, 0.9f, glowCol, 2.6f);
            Material mDark = MakeMaterial(new Color(0.06f, 0.08f, 0.12f), 0.7f, 0.4f);

            GameObject root = new GameObject("Blaster_" + w.code);
            if (parent != null) root.transform.SetParent(parent, false);

            var rig = new BlasterRig { root = root };

            // Main chassis shaped per weapon class
            float length = weaponId == WeaponId.PulsePistol ? 0.34f :
                           weaponId == WeaponId.ArcSMG ? 0.50f :
                           weaponId == WeaponId.ScatterShotgun ? 0.66f :
                           weaponId == WeaponId.LongshotSniper ? 0.98f :
                           weaponId == WeaponId.SiegeLauncher ? 0.78f : 0.70f;

            float bodyW = weaponId == WeaponId.SiegeLauncher ? 0.14f :
                          weaponId == WeaponId.ScatterShotgun ? 0.105f : 0.085f;
            float bodyH = weaponId == WeaponId.SiegeLauncher ? 0.145f : 0.105f;

            Part("Receiver", PrimitiveType.Cube, root.transform, new Vector3(0, 0, length * 0.08f), new Vector3(bodyW, bodyH, length * 0.56f), mPrimary);
            Part("Shroud", PrimitiveType.Cube, root.transform, new Vector3(0, bodyH * 0.36f, length * 0.16f), new Vector3(bodyW * 0.82f, bodyH * 0.42f, length * 0.48f), mSecondary);

            // Barrel
            float barrelLen = length * 0.52f;
            float barrelZ = length * 0.42f;
            if (weaponId == WeaponId.ScatterShotgun)
            {
                Part("BarrelL", PrimitiveType.Cylinder, root.transform, new Vector3(-0.028f, 0.01f, barrelZ), new Vector3(0.042f, barrelLen * 0.5f, 0.042f), mDark, new Vector3(90, 0, 0));
                Part("BarrelR", PrimitiveType.Cylinder, root.transform, new Vector3(0.028f, 0.01f, barrelZ), new Vector3(0.042f, barrelLen * 0.5f, 0.042f), mDark, new Vector3(90, 0, 0));
            }
            else if (weaponId == WeaponId.SiegeLauncher)
            {
                Part("Tube", PrimitiveType.Cylinder, root.transform, new Vector3(0, 0.02f, barrelZ), new Vector3(0.11f, barrelLen * 0.5f, 0.11f), mDark, new Vector3(90, 0, 0));
            }
            else
            {
                Part("Barrel", PrimitiveType.Cylinder, root.transform, new Vector3(0, 0.015f, barrelZ), new Vector3(0.046f, barrelLen * 0.5f, 0.046f), mDark, new Vector3(90, 0, 0));
            }

            // Neon energy rails (both sides + top core strip)
            GameObject gL = Part("GlowL", PrimitiveType.Cube, root.transform, new Vector3(-bodyW * 0.52f, 0.01f, length * 0.15f), new Vector3(0.012f, 0.022f, length * 0.52f), mGlow);
            GameObject gR = Part("GlowR", PrimitiveType.Cube, root.transform, new Vector3(bodyW * 0.52f, 0.01f, length * 0.15f), new Vector3(0.012f, 0.022f, length * 0.52f), mGlow);
            GameObject gM = Part("GlowMuzzle", PrimitiveType.Cylinder, root.transform, new Vector3(0, 0.015f, length * 0.66f), new Vector3(0.056f, 0.014f, 0.056f), mGlow, new Vector3(90, 0, 0));
            rig.glowRenderers = new[] { gL.GetComponent<Renderer>(), gR.GetComponent<Renderer>(), gM.GetComponent<Renderer>() };

            // Grip & Stock
            Part("Grip", PrimitiveType.Cube, root.transform, new Vector3(0, -0.105f, -0.05f), new Vector3(0.055f, 0.15f, 0.075f), mDark, new Vector3(16f, 0, 0));
            if (weaponId != WeaponId.PulsePistol)
            {
                Part("MagCell", PrimitiveType.Cube, root.transform, new Vector3(0, -0.095f, 0.10f), new Vector3(0.048f, 0.12f, 0.068f), mSecondary, new Vector3(-8f, 0, 0));
                Part("Stock", PrimitiveType.Cube, root.transform, new Vector3(0, -0.015f, -0.21f), new Vector3(0.06f, 0.088f, 0.22f), mPrimary);
            }

            // Sight rail attachment
            GameObject sightGo = new GameObject("ReflexSight");
            sightGo.transform.SetParent(root.transform, false);
            sightGo.transform.localPosition = new Vector3(0, bodyH * 0.68f, 0.04f);
            if (sight.enablesReflex || weaponId == WeaponId.LongshotSniper)
            {
                Part("SightBase", PrimitiveType.Cube, sightGo.transform, Vector3.zero, new Vector3(0.055f, 0.02f, 0.08f), mDark);
                Part("SightFrameL", PrimitiveType.Cube, sightGo.transform, new Vector3(-0.026f, 0.032f, 0), new Vector3(0.008f, 0.052f, 0.018f), mSecondary);
                Part("SightFrameR", PrimitiveType.Cube, sightGo.transform, new Vector3(0.026f, 0.032f, 0), new Vector3(0.008f, 0.052f, 0.018f), mSecondary);
                Part("SightTop", PrimitiveType.Cube, sightGo.transform, new Vector3(0, 0.056f, 0), new Vector3(0.06f, 0.008f, 0.018f), mSecondary);
                Part("SightDot", PrimitiveType.Sphere, sightGo.transform, new Vector3(0, 0.032f, 0), Vector3.one * 0.012f, mGlow);
            }
            rig.reflexSight = sightGo;

            // Muzzle point
            GameObject muz = new GameObject("Muzzle");
            muz.transform.SetParent(root.transform, false);
            muz.transform.localPosition = new Vector3(0, 0.015f, length * 0.70f);
            rig.muzzle = muz.transform;

            // Tactical Laser Pointer
            if (laser.enablesLaser)
            {
                GameObject lp = Part("LaserPod", PrimitiveType.Cylinder, root.transform, new Vector3(bodyW * 0.56f, -0.022f, length * 0.25f), new Vector3(0.024f, 0.045f, 0.024f), mDark, new Vector3(90, 0, 0));
                LineRenderer lr = lp.AddComponent<LineRenderer>();
                lr.positionCount = 2;
                lr.startWidth = 0.008f;
                lr.endWidth = 0.003f;
                lr.material = MakeUnlitGlow(glowCol);
                lr.useWorldSpace = true;
                rig.laserBeam = lr;
            }

            // Tactical Flashlight
            if (light.enablesFlashlight)
            {
                GameObject fl = Part("FlashlightPod", PrimitiveType.Cylinder, root.transform, new Vector3(-bodyW * 0.56f, -0.022f, length * 0.25f), new Vector3(0.03f, 0.05f, 0.03f), mDark, new Vector3(90, 0, 0));
                Light spot = fl.AddComponent<Light>();
                spot.type = LightType.Spot;
                spot.color = new Color(0.88f, 0.96f, 1f);
                spot.intensity = 3.2f;
                spot.range = 28f;
                spot.spotAngle = 44f;
                fl.transform.localRotation = Quaternion.identity;
                rig.flashlight = spot;
            }

            return rig;
        }

        public static GameObject BuildDrone(DroneKind kind, TeamId team, out TargetEntity entity)
        {
            Color accent = kind == DroneKind.Boss ? GameConfig.Danger :
                           kind == DroneKind.Shield ? GameConfig.Cyan :
                           kind == DroneKind.Bomber ? GameConfig.Orange : GameConfig.Gold;

            Material mHull = MakeMaterial(new Color(0.11f, 0.14f, 0.21f), 0.78f, 0.65f);
            Material mTrim = MakeMaterial(new Color(0.24f, 0.29f, 0.39f), 0.65f, 0.55f);
            Material mCore = MakeMaterial(accent, 0.1f, 0.9f, accent, 3.0f);

            float scale = kind == DroneKind.Boss ? 2.65f : kind == DroneKind.Bomber ? 1.35f : 1.0f;
            GameObject root = new GameObject("Drone_" + kind);

            // Core body
            GameObject core = Part("Core", PrimitiveType.Sphere, root.transform, Vector3.zero, Vector3.one * (0.72f * scale), mHull);
            GameObject eye = Part("Eye", PrimitiveType.Sphere, root.transform, new Vector3(0, 0, 0.30f * scale), Vector3.one * (0.30f * scale), mCore);

            // Wing ring / thrusters
            Part("Ring", PrimitiveType.Cylinder, root.transform, Vector3.zero, new Vector3(1.45f * scale, 0.08f * scale, 1.45f * scale), mTrim);
            Part("WingL", PrimitiveType.Cube, root.transform, new Vector3(-0.78f * scale, 0, 0), new Vector3(0.46f * scale, 0.12f * scale, 0.64f * scale), mHull);
            Part("WingR", PrimitiveType.Cube, root.transform, new Vector3(0.78f * scale, 0, 0), new Vector3(0.46f * scale, 0.12f * scale, 0.64f * scale), mHull);
            Part("GlowL", PrimitiveType.Sphere, root.transform, new Vector3(-0.96f * scale, 0, 0.1f), Vector3.one * (0.18f * scale), mCore);
            Part("GlowR", PrimitiveType.Sphere, root.transform, new Vector3(0.96f * scale, 0, 0.1f), Vector3.one * (0.18f * scale), mCore);

            if (kind == DroneKind.Boss)
            {
                Part("Crown", PrimitiveType.Cube, root.transform, new Vector3(0, 0.56f * scale, 0), new Vector3(0.95f * scale, 0.18f * scale, 0.95f * scale), mTrim);
                Part("WeakSpotTop", PrimitiveType.Sphere, root.transform, new Vector3(0, 0.72f * scale, 0), Vector3.one * 0.45f, mCore);
                Part("CannonL", PrimitiveType.Cylinder, root.transform, new Vector3(-0.65f * scale, -0.35f * scale, 0.35f * scale), new Vector3(0.24f, 0.75f, 0.24f), mTrim, new Vector3(90, 0, 0));
                Part("CannonR", PrimitiveType.Cylinder, root.transform, new Vector3(0.65f * scale, -0.35f * scale, 0.35f * scale), new Vector3(0.24f, 0.75f, 0.24f), mTrim, new Vector3(90, 0, 0));
            }
            else if (kind == DroneKind.Shield)
            {
                Material mShield = MakeUnlitGlow(new Color(0f, 0.9f, 1f, 0.45f));
                Part("ShieldArc", PrimitiveType.Cube, root.transform, new Vector3(0, 0, 0.58f * scale), new Vector3(1.1f * scale, 0.7f * scale, 0.06f), mShield);
            }

            // Colliders for crisp body + critical eye hit detection
            entity = root.AddComponent<TargetEntity>();
            entity.isDrone = true;
            entity.droneKind = kind;
            entity.team = team;
            entity.maxHp = kind == DroneKind.Boss ? 900f : kind == DroneKind.Bomber ? 140f : kind == DroneKind.Shield ? 110f : 65f;
            entity.hp = entity.maxHp;
            entity.shield = kind == DroneKind.Shield ? 60f : 0f;
            entity.displayName = kind == DroneKind.Boss ? "APEX MOTHERSHIP" : kind.ToString().ToUpperInvariant() + " DRONE";
            entity.accentColor = accent;
            entity.SetupRenderers();

            SphereCollider bodyCol = root.AddComponent<SphereCollider>();
            bodyCol.radius = 0.68f * scale;
            HitboxMarker bodyTag = root.AddComponent<HitboxMarker>();
            bodyTag.entity = entity;
            bodyTag.isHeadshot = false;

            SphereCollider eyeCol = eye.AddComponent<SphereCollider>();
            eyeCol.radius = 0.55f;
            HitboxMarker eyeTag = eye.AddComponent<HitboxMarker>();
            eyeTag.entity = entity;
            eyeTag.isHeadshot = true;

            core.name = "DroneHull";
            return root;
        }

        public static GameObject BuildOperator(string name, Color color, TeamId team, out TargetEntity entity)
        {
            Material mSuit = MakeMaterial(new Color(0.11f, 0.15f, 0.24f), 0.55f, 0.55f);
            Material mArmor = MakeMaterial(color, 0.65f, 0.65f, color, 0.55f);
            Material mVisor = MakeMaterial(color, 0.1f, 0.95f, color, 2.8f);

            GameObject root = new GameObject("Operator_" + name);

            // Legs
            Part("LegL", PrimitiveType.Capsule, root.transform, new Vector3(-0.18f, 0.45f, 0), new Vector3(0.22f, 0.45f, 0.22f), mSuit);
            Part("LegR", PrimitiveType.Capsule, root.transform, new Vector3(0.18f, 0.45f, 0), new Vector3(0.22f, 0.45f, 0.22f), mSuit);
            // Torso + chest glowing plate
            Part("Torso", PrimitiveType.Cube, root.transform, new Vector3(0, 1.15f, 0), new Vector3(0.56f, 0.68f, 0.30f), mArmor);
            Part("CoreStrip", PrimitiveType.Cube, root.transform, new Vector3(0, 1.18f, 0.16f), new Vector3(0.28f, 0.18f, 0.04f), mVisor);
            // Arms & simple blaster
            Part("ArmL", PrimitiveType.Capsule, root.transform, new Vector3(-0.38f, 1.12f, 0.08f), new Vector3(0.16f, 0.36f, 0.16f), mSuit, new Vector3(32, 0, 0));
            Part("ArmR", PrimitiveType.Capsule, root.transform, new Vector3(0.38f, 1.12f, 0.16f), new Vector3(0.16f, 0.36f, 0.16f), mSuit, new Vector3(68, 0, 0));
            Part("Gun", PrimitiveType.Cube, root.transform, new Vector3(0.38f, 1.16f, 0.48f), new Vector3(0.08f, 0.10f, 0.50f), mSuit);
            Part("GunGlow", PrimitiveType.Cube, root.transform, new Vector3(0.38f, 1.16f, 0.72f), new Vector3(0.06f, 0.06f, 0.05f), mVisor);
            // Head + Visor
            GameObject head = Part("Head", PrimitiveType.Sphere, root.transform, new Vector3(0, 1.72f, 0), Vector3.one * 0.36f, mSuit);
            Part("Visor", PrimitiveType.Cube, root.transform, new Vector3(0, 1.73f, 0.14f), new Vector3(0.28f, 0.11f, 0.12f), mVisor);
            // Base team ring
            Part("TeamRing", PrimitiveType.Cylinder, root.transform, new Vector3(0, 0.03f, 0), new Vector3(1.1f, 0.02f, 1.1f), mVisor);

            entity = root.AddComponent<TargetEntity>();
            entity.isDrone = false;
            entity.team = team;
            entity.maxHp = 100f;
            entity.hp = 100f;
            entity.shield = 25f;
            entity.displayName = name;
            entity.accentColor = color;
            entity.SetupRenderers();

            CapsuleCollider bodyCol = root.AddComponent<CapsuleCollider>();
            bodyCol.center = new Vector3(0, 0.92f, 0);
            bodyCol.height = 1.65f;
            bodyCol.radius = 0.42f;
            HitboxMarker bodyTag = root.AddComponent<HitboxMarker>();
            bodyTag.entity = entity;
            bodyTag.isHeadshot = false;

            SphereCollider headCol = head.AddComponent<SphereCollider>();
            headCol.radius = 0.62f;
            HitboxMarker headTag = head.AddComponent<HitboxMarker>();
            headTag.entity = entity;
            headTag.isHeadshot = true;

            return root;
        }
    }
}
