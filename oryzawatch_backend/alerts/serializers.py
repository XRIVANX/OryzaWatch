from rest_framework import serializers
from .models import Alert

class AlertSerializer(serializers.ModelSerializer):
    # True/False for an outbreak alert whose hotspot is still open/resolved,
    # None for alerts with no hotspot. The apps use it to stop showing an
    # outbreak banner once MAO marks the hotspot safe/resolved.
    hotspot_active = serializers.SerializerMethodField()

    class Meta:
        model = Alert
        fields = ['id', 'title', 'message', 'severity', 'is_read', 'created_at', 'hotspot', 'hotspot_active']
        # Only is_read is writable via the mark-read endpoint - a recipient
        # should never be able to rewrite the content of their own alert.
        read_only_fields = ['title', 'message', 'severity', 'created_at', 'hotspot']

    def get_hotspot_active(self, obj):
        return obj.hotspot.is_active if obj.hotspot_id else None
