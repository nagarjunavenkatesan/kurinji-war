using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public enum DroneKind
    {
        Scout,
        Shield,
        Bomber,
        Boss
    }

    public class HitboxMarker : MonoBehaviour
    {
        public TargetEntity entity;
        public bool isHeadshot;
    }

    /// <summary>
    /// Shared damageable entity for AR drones, boss motherships, AI bots, and remote P2P operators.
    /// </summary>
    public class TargetEntity : MonoBehaviour
    {
        public string entityId;
        public string displayName = "TARGET";
        public bool isDrone;
        public bool isRemotePlayer;
        public DroneKind droneKind = DroneKind.Scout;
        public TeamId team = TeamId.None;
        public Color accentColor = Color.cyan;

        public float maxHp = 100f;
        public float hp = 100f;
        public float shield = 0f;
        public float maxShield = 60f;
        public float blindUntilTime = 0f;
        public bool isDead;
        public float respawnAtTime;

        public bool IsBlinded => Time.time < blindUntilTime;
        public System.Action<TargetEntity, string, bool> OnEliminated;

        private Renderer[] _renderers;
        private float _hitFlashTimer;
        private Color[] _origColors;

        public void SetupRenderers()
        {
            _renderers = GetComponentsInChildren<Renderer>(true);
            _origColors = new Color[_renderers.Length];
            for (int i = 0; i < _renderers.Length; i++)
            {
                if (_renderers[i].material.HasProperty("_Color"))
                    _origColors[i] = _renderers[i].material.color;
            }
        }

        public void ApplyDamage(float amount, string attackerId, bool isHeadshot)
        {
            if (isDead || amount <= 0f) return;

            float remaining = amount;
            if (shield > 0f)
            {
                float absorbed = Mathf.Min(shield, remaining);
                shield -= absorbed;
                remaining -= absorbed;
            }
            hp = Mathf.Max(0f, hp - remaining);
            _hitFlashTimer = 0.085f;
            SetFlash(true);

            if (hp <= 0f)
            {
                isDead = true;
                OnEliminated?.Invoke(this, attackerId, isHeadshot);
            }
        }

        public void Blind(float duration)
        {
            blindUntilTime = Mathf.Max(blindUntilTime, Time.time + duration);
        }

        public void Revive(Vector3 position)
        {
            isDead = false;
            hp = maxHp;
            shield = isDrone && droneKind == DroneKind.Shield ? 60f : (isDrone ? 0f : 25f);
            transform.position = position;
            gameObject.SetActive(true);
            SetFlash(false);
        }

        private void SetFlash(bool flash)
        {
            if (_renderers == null) return;
            for (int i = 0; i < _renderers.Length; i++)
            {
                if (_renderers[i] == null || !_renderers[i].material.HasProperty("_Color")) continue;
                _renderers[i].material.color = flash ? Color.white : _origColors[i];
            }
        }

        private void Update()
        {
            if (_hitFlashTimer > 0f)
            {
                _hitFlashTimer -= Time.deltaTime;
                if (_hitFlashTimer <= 0f) SetFlash(false);
            }
        }
    }
}
